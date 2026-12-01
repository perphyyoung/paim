//! 提示词领域服务：承载提示词的业务规则。
//! 领域层不感知 Tauri，通过注入的事务获取连接访问数据。
//! 表结构与字段名与 prompt-manager 一致。

use crate::domain::list_query::{self, ListQuery};
use crate::domain::similarity_service;
use crate::domain::tag_manager::{tags_by_owner, TagDomain};
use crate::domain::thumbnail_service::{self, ThumbnailEnsureFixed};
use crate::infra::error::AppError;
use rusqlite::types::Value;
use rusqlite::{Connection, OptionalExtension, Result};
use std::collections::{HashMap, HashSet};

use serde::Serialize;

#[derive(Debug, Serialize, Clone, specta::Type)]
pub struct Prompt {
    pub id: String,
    pub title: String,
    pub content: String,
    pub content_translate: String,
    pub created_at: String,
    pub updated_at: String,
    pub is_deleted: bool,
    pub deleted_at: Option<String>,
    pub is_favorite: bool,
    pub is_safe: bool,
    pub remark: String,
    /// 相似度向量是否已建立（`vec IS NOT NULL`）：详情页展示索引状态，保存时据此决定是否弹失效确认
    pub has_vec: bool,
}

fn validate_content(content: &str) -> Result<String> {
    let trimmed = content.trim();
    if trimmed.is_empty() {
        return Err(rusqlite::Error::InvalidParameterName(
            "提示词内容不能为空".to_string(),
        ));
    }
    Ok(trimmed.to_string())
}

pub fn create(conn: &Connection, content: &str, title: Option<String>) -> Result<Prompt> {
    let content = validate_content(content)?;
    let mut title = title
        .map(|t| t.trim().to_string())
        .filter(|t| !t.is_empty())
        .unwrap_or_default();
    let id = crate::infra::db::gen_id(crate::infra::db::PROMPT_ID_PREFIX);
    // 与 pm 一致：未提供标题时，用提示词 id 作为标题
    if title.is_empty() {
        title = id.clone();
    }

    // 单条 INSERT 原子生效，不开事务；调用方需要多步原子性时在外层自行包事务
    conn.execute(
        "INSERT INTO prompts(id, title, content) VALUES (?1, ?2, ?3)",
        rusqlite::params![id, title, content],
    )?;
    Ok(get_by_id(conn, &id)?.expect("inserted prompt must exist"))
}

pub fn get_by_id(conn: &Connection, id: &str) -> Result<Option<Prompt>> {
    let mut stmt = conn.prepare(
        "SELECT id, title, content, content_translate, created_at, updated_at, is_deleted, deleted_at, is_favorite, is_safe, remark, vec IS NOT NULL
         FROM prompts WHERE id = ?1",
    )?;
    let mut rows = stmt.query_map(rusqlite::params![id], row_to_prompt)?;
    rows.next().transpose()
}

/// 列出全部未软删除提示词，按更新时间倒序。
/// 说明：主页分页走 `list_page`（含排序/搜索/筛选下推），此全量列表前端不在调用，
/// **主要供 e2e 数据准备与断言使用**（命令 `list_prompts`，见 e2e-helpers）；保留非死代码。
pub fn list(conn: &Connection) -> Result<Vec<PromptCard>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT {PCARD_COLS}
         FROM prompts WHERE is_deleted = 0 ORDER BY updated_at DESC"
    ))?;
    let rows = stmt.query_map([], row_to_prompt_card)?;
    rows.collect()
}

/// 主页/回收站列表的卡片投影：与 `Prompt` 相比去掉恒定的 `is_deleted`
/// （未删除列表恒 false、回收站恒 true，前端零使用），与图像侧 `ImageCard` 对称。
/// `content` / `content_translate` / `remark` 为卡片与详情编辑所需，保留在投影内。
#[derive(Debug, Serialize, Clone, specta::Type)]
pub struct PromptCard {
    pub id: String,
    pub title: String,
    pub content: String,
    pub content_translate: String,
    pub created_at: String,
    pub updated_at: String,
    pub deleted_at: Option<String>,
    pub is_favorite: bool,
    pub is_safe: bool,
    pub remark: String,
    /// 相似度向量是否已建立（`vec IS NOT NULL`）：卡片/详情数据自带索引状态，无额外查询
    pub has_vec: bool,
}

/// 分页提示词列表：items 为本页，total 为符合条件总数。
#[derive(Debug, Serialize, Clone, specta::Type)]
pub struct PaginatedPrompts {
    pub items: Vec<PromptCard>,
    pub total: i64,
    /// 搜索正则在进入 SQL 前就判定非法：本次返回空结果，前端据此提示「非法正则」而非「无匹配」
    pub invalid_regex: bool,
}

/// 卡片投影列：与 `PromptCard` 字段一一对应，顺序即 `row_to_prompt_card` 的取列顺序。
const PCARD_COLS: &str =
    "id, title, content, content_translate, created_at, updated_at, deleted_at, is_favorite, is_safe, remark, vec IS NOT NULL";

fn row_to_prompt_card(row: &rusqlite::Row) -> Result<PromptCard> {
    Ok(PromptCard {
        id: row.get(0)?,
        title: row.get(1)?,
        content: row.get(2)?,
        content_translate: row.get(3)?,
        created_at: row.get(4)?,
        updated_at: row.get(5)?,
        deleted_at: row.get(6)?,
        is_favorite: row.get(7)?,
        is_safe: row.get(8)?,
        remark: row.get(9)?,
        has_vec: row.get(10)?,
    })
}

/// 按给定 id 列表取卡片投影，返回顺序与入参一致（缺失 / 已软删的 id 跳过）。
/// 供「按 id 渲染卡片」的场景使用，如相似度检索结果。
pub fn cards_by_ids(conn: &Connection, ids: &[String]) -> Result<Vec<PromptCard>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT {PCARD_COLS} FROM prompts WHERE id = ?1 AND is_deleted = 0"
    ))?;
    let mut out = Vec::with_capacity(ids.len());
    for id in ids {
        let mut rows = stmt.query(rusqlite::params![id])?;
        if let Some(row) = rows.next()? {
            out.push(row_to_prompt_card(row)?);
        }
    }
    Ok(out)
}

/// 排序键白名单 → 列名（未命中回落 `updated_at`，与旧 `list` 的默认序一致）。
fn sort_column(sort: &str) -> &'static str {
    match sort {
        "createdAt" => "created_at",
        "title" => "title",
        _ => "updated_at",
    }
}

/// 分页查询的 WHERE 片段与绑定值：search（标题 / 内容 / 译文 / 备注 / 标签名）+ 所选标签（AND）+ 反选。
/// 搜索范围与前端 `matchesKeyword([title, content, content_translate, remark], tagNames)` 对齐。
fn page_filter(q: &ListQuery) -> (String, Vec<Value>) {
    let mut sql = String::new();
    let mut params: Vec<Value> = Vec::new();

    let search = q.search.trim();
    if !search.is_empty() {
        match q.search_mode {
            list_query::SearchMode::Substring => {
                // ESCAPE '\' 配合 escape_like：否则用户输入单个 % 会匹配全部、_ 匹配任意单字符
                sql.push_str(
                    " AND (title LIKE ? ESCAPE '\\' OR content LIKE ? ESCAPE '\\' OR content_translate LIKE ? ESCAPE '\\' OR remark LIKE ? ESCAPE '\\'
                           OR EXISTS (SELECT 1 FROM prompt_tag_relations r2 JOIN prompt_tags t2 ON t2.id = r2.tag_id WHERE r2.prompt_id = prompts.id AND t2.name LIKE ? ESCAPE '\\'))",
                );
                let like = format!("%{}%", crate::infra::text_utils::escape_like(search));
                for _ in 0..5 {
                    params.push(Value::Text(like.clone()));
                }
            }
            list_query::SearchMode::Regex => {
                // 正则模式：`X REGEXP ?` 走 `infra::regexp` 注册的标量函数。
                // 语法受 Rust regex 限制（无 lookaround）：整词写 `\bsole\b`，不含 camisole。
                sql.push_str(
                    " AND (title REGEXP ? OR content REGEXP ? OR content_translate REGEXP ? OR remark REGEXP ?
                           OR EXISTS (SELECT 1 FROM prompt_tag_relations r2 JOIN prompt_tags t2 ON t2.id = r2.tag_id WHERE r2.prompt_id = prompts.id AND t2.name REGEXP ?))",
                );
                for _ in 0..5 {
                    params.push(Value::Text(search.to_string()));
                }
            }
        }
    }

    let mut conds: Vec<String> = Vec::new();
    for raw in &q.tags {
        let name = raw.trim();
        if name.is_empty() {
            continue;
        }
        match name {
            list_query::SP_FAVORITE => conds.push("is_favorite = 1".to_string()),
            list_query::SP_MULTI_IMAGE => conds.push(
                "id IN (SELECT pir.prompt_id FROM prompt_image_relations pir
                    JOIN images i ON i.id = pir.image_id AND i.is_deleted = 0
                    GROUP BY pir.prompt_id HAVING COUNT(*) > 1)"
                    .to_string(),
            ),
            list_query::SP_NO_IMAGE => conds.push(
                "id NOT IN (SELECT pir.prompt_id FROM prompt_image_relations pir
                    JOIN images i ON i.id = pir.image_id AND i.is_deleted = 0)"
                    .to_string(),
            ),
            list_query::SP_NO_TAG => conds.push(
                "NOT EXISTS (SELECT 1 FROM prompt_tag_relations r WHERE r.prompt_id = prompts.id)"
                    .to_string(),
            ),
            // 无向＝未建立相似度向量；与设置页增量索引的待处理集合（similarity_service::pending_prompts）同集
            list_query::SP_NO_VEC => conds.push("vec IS NULL".to_string()),
            list_query::SP_SINGLE_LANG => {
                conds.push("COALESCE(content_translate, '') = ''".to_string())
            }
            list_query::SP_SAFE => conds.push("is_safe = 1".to_string()),
            list_query::SP_UNSAFE => conds.push("is_safe = 0".to_string()),
            other => {
                conds.push(
                    "EXISTS (SELECT 1 FROM prompt_tag_relations r JOIN prompt_tags t ON t.id = r.tag_id WHERE r.prompt_id = prompts.id AND t.name = ?)"
                        .to_string(),
                );
                params.push(Value::Text(other.to_string()));
            }
        }
    }
    if !conds.is_empty() {
        let joined = conds.join(" AND ");
        if q.inverted {
            sql.push_str(&format!(" AND NOT ({joined})"));
        } else {
            sql.push_str(&format!(" AND {joined}"));
        }
    }
    (sql, params)
}

/// 正则模式下搜索词非法（空搜索不算过滤，直接放行）。
fn regex_invalid(q: &ListQuery) -> bool {
    q.search_mode == list_query::SearchMode::Regex
        && !q.search.trim().is_empty()
        && crate::infra::regexp::validate(q.search.trim()).is_err()
}

/// 主页分页列表：排序 / 搜索 / 标签筛选（含特殊标签）全部下推到 SQL，返回本页与总数。
pub fn list_page(conn: &Connection, q: &ListQuery) -> Result<PaginatedPrompts> {
    // 正则模式先校验：非法直接返回空结果 + 标记（不做全表扫描；前端显示「非法正则」而非「无匹配」）
    if regex_invalid(q) {
        return Ok(PaginatedPrompts {
            items: Vec::new(),
            total: 0,
            invalid_regex: true,
        });
    }
    if list_query::is_random(&q.sort) {
        let (filter, params) = page_filter(q);
        return list_query::random_paged(
            conn,
            q,
            "prompts",
            PCARD_COLS,
            &filter,
            &params,
            &|row| {
                let card = row_to_prompt_card(row)?;
                Ok((card.id.clone(), card))
            },
            |items, total, invalid_regex| PaginatedPrompts {
                items,
                total,
                invalid_regex,
            },
        );
    }
    let (filter, mut params) = page_filter(q);
    let total: i64 = conn.query_row(
        &format!("SELECT COUNT(*) FROM prompts WHERE is_deleted = 0{filter}"),
        rusqlite::params_from_iter(params.iter()),
        |r| r.get(0),
    )?;

    let sql = format!(
        "SELECT {PCARD_COLS} FROM prompts WHERE is_deleted = 0{filter}
         ORDER BY {} {}, id {} LIMIT ? OFFSET ?",
        sort_column(&q.sort),
        list_query::order_dir(q.desc),
        list_query::order_dir(q.desc)
    );
    params.push(Value::Integer(list_query::clamp_limit(q.limit)));
    params.push(Value::Integer(list_query::clamp_offset(q.offset)));
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(
        rusqlite::params_from_iter(params.iter()),
        row_to_prompt_card,
    )?;
    Ok(PaginatedPrompts {
        items: rows.collect::<Result<Vec<_>>>()?,
        total,
        invalid_regex: false,
    })
}

/// 同条件只取 id（全选 / 反选 / 批量操作用），条数封顶 `MAX_IDS`。
pub fn list_ids(conn: &Connection, q: &ListQuery) -> Result<Vec<String>> {
    // 非法正则没有可匹配的条目：不跑 SQL（否则会全表扫一遍必然失败的正则）
    if regex_invalid(q) {
        return Ok(Vec::new());
    }
    if list_query::is_random(&q.sort) {
        let (filter, params) = page_filter(q);
        return list_query::random_ids(conn, q, "prompts", &filter, &params);
    }
    let (filter, params) = page_filter(q);
    let sql = format!(
        "SELECT id FROM prompts WHERE is_deleted = 0{filter}
         ORDER BY {} {}, id {} LIMIT {} OFFSET 0",
        sort_column(&q.sort),
        list_query::order_dir(q.desc),
        list_query::order_dir(q.desc),
        list_query::MAX_IDS
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(rusqlite::params_from_iter(params.iter()), |r| r.get(0))?;
    rows.collect()
}

/// 特殊标签命中数（基于全部未删除提示词，不含搜索 / 标签条件，与前端 specialCounts 口径一致）。
/// 关联计数走派生表聚合（先 GROUP BY 再 LEFT JOIN），避免相关子查询的计划退化（与 image 侧同构）。
pub fn special_tags_counts(conn: &Connection) -> Result<HashMap<String, i64>> {
    let sql = "
        SELECT
           COUNT(CASE WHEN p.is_favorite = 1 THEN 1 END),
           COUNT(CASE WHEN COALESCE(pr.cnt, 0) > 1 THEN 1 END),
           COUNT(CASE WHEN COALESCE(pr.cnt, 0) = 0 THEN 1 END),
           COUNT(CASE WHEN p.is_safe = 1 THEN 1 END),
           COUNT(CASE WHEN p.is_safe = 0 THEN 1 END),
           COUNT(CASE WHEN COALESCE(p.content_translate, '') = '' THEN 1 END),
           COUNT(CASE WHEN NOT EXISTS (
             SELECT 1 FROM prompt_tag_relations r WHERE r.prompt_id = p.id) THEN 1 END),
           COUNT(CASE WHEN p.vec IS NULL THEN 1 END)
         FROM prompts p
         LEFT JOIN (SELECT pir.prompt_id, COUNT(*) cnt
                    FROM prompt_image_relations pir
                    JOIN images i ON i.id = pir.image_id AND i.is_deleted = 0
                    GROUP BY pir.prompt_id) pr ON pr.prompt_id = p.id
         WHERE p.is_deleted = 0";
    let (fav, multi, no_img, safe, unsafe_, single, no_tag, no_vec) =
        conn.query_row(sql, [], |r| {
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, i64>(1)?,
                r.get::<_, i64>(2)?,
                r.get::<_, i64>(3)?,
                r.get::<_, i64>(4)?,
                r.get::<_, i64>(5)?,
                r.get::<_, i64>(6)?,
                r.get::<_, i64>(7)?,
            ))
        })?;
    let mut m = HashMap::new();
    m.insert(list_query::SP_FAVORITE.to_string(), fav);
    m.insert(list_query::SP_MULTI_IMAGE.to_string(), multi);
    m.insert(list_query::SP_NO_IMAGE.to_string(), no_img);
    m.insert(list_query::SP_SAFE.to_string(), safe);
    m.insert(list_query::SP_UNSAFE.to_string(), unsafe_);
    m.insert(list_query::SP_SINGLE_LANG.to_string(), single);
    m.insert(list_query::SP_NO_TAG.to_string(), no_tag);
    m.insert(list_query::SP_NO_VEC.to_string(), no_vec);
    Ok(m)
}

/// 删除到回收站：标记为已删除（与图像回收站机制一致）。
/// 软删除是明显的更新操作，同步刷新 updated_at；关联图像的「关联提示词」列表会因
/// is_deleted 过滤少一条（隐式解绑，与 purge 语义一致），同步刷对方 updated_at。
pub fn remove(conn: &Connection, id: &str) -> Result<()> {
    let tx = conn.unchecked_transaction()?;
    tx.execute(
        "UPDATE prompts
         SET is_deleted = 1,
             deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'),
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id = ?1",
        rusqlite::params![id],
    )?;
    tx.execute(
        "UPDATE images SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id IN (SELECT image_id FROM prompt_image_relations WHERE prompt_id = ?1)",
        rusqlite::params![id],
    )?;
    tx.commit()?;
    Ok(())
}

/// 列出回收站中的提示词（已软删除），按删除时间倒序。
pub fn list_trashed(conn: &Connection) -> Result<Vec<PromptCard>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT {PCARD_COLS}
         FROM prompts WHERE is_deleted = 1 ORDER BY deleted_at DESC, id DESC"
    ))?;
    let rows = stmt.query_map([], row_to_prompt_card)?;
    rows.collect()
}

/// 恢复软删除的提示词。恢复是明显的更新操作，同步刷新 updated_at；
/// 关联图像视为隐式重新关联，一并刷新对方 updated_at。
pub fn restore(conn: &Connection, id: &str) -> Result<Option<Prompt>> {
    let tx = conn.unchecked_transaction()?;
    tx.execute(
        "UPDATE prompts
         SET is_deleted = 0, deleted_at = NULL,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id = ?1",
        rusqlite::params![id],
    )?;
    tx.execute(
        "UPDATE images SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id IN (SELECT image_id FROM prompt_image_relations WHERE prompt_id = ?1)",
        rusqlite::params![id],
    )?;
    tx.commit()?;
    get_by_id(conn, id)
}

/// 彻底删除提示词（关联关系随外键级联删除）。
/// 级联删除视为隐式解绑，同步刷新关联图像的 updated_at。
pub fn purge(conn: &Connection, id: &str) -> Result<()> {
    let tx = conn.unchecked_transaction()?;
    let related_image_ids: Vec<String> = {
        let mut stmt =
            tx.prepare("SELECT image_id FROM prompt_image_relations WHERE prompt_id = ?1")?;
        let rows = stmt.query_map(rusqlite::params![id], |r| r.get(0))?;
        rows.collect::<Result<Vec<String>>>()?
    };
    tx.execute("DELETE FROM prompts WHERE id = ?1", rusqlite::params![id])?;
    if !related_image_ids.is_empty() {
        let placeholders = vec!["?"; related_image_ids.len()].join(",");
        tx.execute(
            &format!(
                "UPDATE images SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
                 WHERE id IN ({placeholders})"
            ),
            rusqlite::params_from_iter(related_image_ids.iter()),
        )?;
    }
    tx.commit()?;
    Ok(())
}

/// 恢复全部回收站提示词，返回恢复数量。恢复是明显的更新操作，同步刷新 updated_at；
/// 关联图像视为隐式重新关联，一并刷新对方 updated_at。
/// 先刷后恢复：恢复完成后无法区分哪些提示词刚被恢复，会误刷无关图像。
pub fn restore_all(conn: &Connection) -> Result<usize> {
    let tx = conn.unchecked_transaction()?;
    tx.execute(
        "UPDATE images SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id IN (SELECT pir.image_id FROM prompt_image_relations pir
                      JOIN prompts p ON p.id = pir.prompt_id WHERE p.is_deleted = 1)",
        [],
    )?;
    let count = tx.execute(
        "UPDATE prompts
         SET is_deleted = 0, deleted_at = NULL,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE is_deleted = 1",
        [],
    )?;
    tx.commit()?;
    Ok(count)
}

/// 清空回收站提示词（关联关系随外键级联删除），返回清理数量。
/// 级联删除视为隐式解绑，同步刷新关联图像的 updated_at。
pub fn empty_trash(conn: &Connection) -> Result<usize> {
    let tx = conn.unchecked_transaction()?;
    let count = tx.execute("DELETE FROM prompts WHERE is_deleted = 1", [])?;
    // 关联行已随删除级联消失，只能刷全部图像（回收站清空本身低频，可接受）
    tx.execute(
        "UPDATE images SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id IN (SELECT image_id FROM prompt_image_relations)",
        [],
    )?;
    tx.commit()?;
    Ok(count)
}

/// 更新提示词详情字段（标题/内容/翻译/备注/收藏/安全）。仅更新传入 `Some` 的字段，未传的字段不动。
/// 非空校验（标题/内容必填）与逐字段脏检查由前端负责，前端只把真正变化的字段传进来；后端不再校验、不再比较。
/// `Some("")` 表示显式清空（翻译/备注允许），与「不更新」的 `None` 语义区分。
pub fn update_detail(
    conn: &Connection,
    id: &str,
    title: Option<String>,
    content: Option<String>,
    content_translate: Option<String>,
    remark: Option<String>,
    is_favorite: Option<bool>,
    is_safe: Option<bool>,
) -> std::result::Result<Option<Prompt>, AppError> {
    let mut sets: Vec<String> = Vec::new();
    let mut params: Vec<Box<dyn rusqlite::types::ToSql>> = Vec::new();
    if let Some(v) = title {
        sets.push("title = ?".into());
        params.push(Box::new(v.trim().to_string()));
    }
    if let Some(v) = content {
        let v = v.trim().to_string();
        sets.push("content = ?".into());
        params.push(Box::new(v.clone()));
        // 内容的**规范化形态**变了才让向量失效：仅排版调整（首尾空白、标点旁空白、连续空白折叠，
        // 规则见 similarity_service::canonical_text）不清向量，省掉无谓重算
        let old_content: Option<String> = conn
            .query_row(
                "SELECT content FROM prompts WHERE id = ?1",
                rusqlite::params![id],
                |r| r.get(0),
            )
            .optional()?
            .flatten();
        let invalidated = match old_content {
            Some(old) => {
                similarity_service::canonical_text(&old) != similarity_service::canonical_text(&v)
            }
            None => false,
        };
        if invalidated {
            sets.push("vec = NULL".into());
        }
    }
    if let Some(v) = content_translate {
        sets.push("content_translate = ?".into());
        params.push(Box::new(v));
    }
    if let Some(v) = remark {
        sets.push("remark = ?".into());
        params.push(Box::new(v));
    }
    if let Some(v) = is_favorite {
        sets.push("is_favorite = ?".into());
        params.push(Box::new(v as i64));
    }
    if let Some(v) = is_safe {
        sets.push("is_safe = ?".into());
        params.push(Box::new(v as i64));
    }

    // 没有任何字段需要更新：不写库，updated_at 保持不变
    if sets.is_empty() {
        return Ok(get_by_id(conn, id)?);
    }

    sets.push("updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')".into());
    let sql = format!("UPDATE prompts SET {} WHERE id = ?", sets.join(", "));
    params.push(Box::new(id.to_string()));
    conn.execute(
        &sql,
        rusqlite::params_from_iter(params.iter().map(|b| b.as_ref())),
    )?;
    Ok(get_by_id(conn, id)?)
}

/// 提示词关联的（未删除）图像及其标签，供详情页图像网格展示。
#[derive(Debug, serde::Serialize, Clone, specta::Type)]
pub struct RelatedImage {
    pub id: String,
    pub file_name: String,
    /// 原图像绝对路径（前端配合 convertFileSrc 加载）。
    pub src: String,
    pub tags: Vec<String>,
}

/// 返回一个提示词关联的（未删除）图像列表：id、文件名、原图绝对路径、标签。
pub fn list_related_images(
    conn: &Connection,
    app: &tauri::AppHandle,
    prompt_id: &str,
) -> Result<Vec<RelatedImage>> {
    list_related_images_with(conn, &crate::infra::db::data_dir(app), prompt_id)
}

/// 与 `list_related_images` 相同，但数据目录由调用方注入（便于脱离 Tauri 单测）。
pub fn list_related_images_with(
    conn: &Connection,
    data_dir: &std::path::Path,
    prompt_id: &str,
) -> Result<Vec<RelatedImage>> {
    let mut stmt = conn.prepare(
        "SELECT img.id, img.file_name, img.relative_path
         FROM prompt_image_relations pir
         JOIN images img ON img.id = pir.image_id
         WHERE pir.prompt_id = ?1 AND img.is_deleted = 0
         ORDER BY pir.sort_order, pir.rowid",
    )?;
    let rows = stmt.query_map(rusqlite::params![prompt_id], |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, Option<String>>(2)?,
        ))
    })?;
    let mut out = Vec::new();
    for row in rows {
        let (id, file_name, src_rel) = row?;
        if let Some(rel) = &src_rel {
            let full = crate::infra::db::data_path(data_dir, rel);
            if !full.exists() {
                crate::log_warn!(
                    "image_missing: id={id} file_name={file_name} caller=list_related_images_with"
                );
            }
        }
        out.push(RelatedImage {
            id,
            file_name,
            src: src_rel
                .map(|rel| {
                    crate::infra::db::data_path(data_dir, &rel)
                        .to_string_lossy()
                        .into_owned()
                })
                .unwrap_or_default(),
            tags: Vec::new(),
        });
    }
    let ids: Vec<&str> = out.iter().map(|i| i.id.as_str()).collect();
    let mut tags = tags_by_owner(conn, TagDomain::Image, &ids)?;
    for img in out.iter_mut() {
        img.tags = tags.remove(&img.id).unwrap_or_default();
    }
    Ok(out)
}

/// 卡片首图查询的共享 SQL：按 `sort_order, rowid` 取每个提示词第一张**有缩略图**的关联图像。
/// 同一行同时返回 `thumbnail_path` 与 `image_id`——卡片背景与悬停原图必须是同一张，
/// 两条命令共用这条 SQL，避免两处口径漂移。
/// `include_deleted_images` 控制是否纳入已软删的关联图像（见 [`thumbs_map`]）。
fn first_image_sql(count: usize, include_deleted_images: bool) -> String {
    let deleted_filter = if include_deleted_images {
        ""
    } else {
        "AND img.is_deleted = 0"
    };
    let placeholders = vec!["?"; count].join(",");
    format!(
        "SELECT prompt_id, thumbnail_path, image_id
         FROM (
            SELECT pir.prompt_id AS prompt_id,
                   img.thumbnail_path AS thumbnail_path,
                   img.id AS image_id,
                   ROW_NUMBER() OVER (PARTITION BY pir.prompt_id ORDER BY pir.sort_order, pir.rowid) AS rn
            FROM prompt_image_relations pir
            JOIN images img ON img.id = pir.image_id
            WHERE img.thumbnail_path IS NOT NULL {deleted_filter}
              AND pir.prompt_id IN ({placeholders})
         )
         WHERE rn = 1"
    )
}

/// 提示词卡片背景映射的共享实现：{promptId: 相对路径}，取每个提示词第一张**有缩略图**
/// 的关联图像（thumbnail_path 为 NULL 的记录自动跳过、让位给后续图像）。
/// `include_deleted_images` 控制是否纳入已软删的关联图像：
/// - false（主页）：只取未删除图像；
/// - true（回收站）：只要关联关系还在就显示，即使关联图像本身也在图像回收站里。
fn thumbs_map(
    conn: &Connection,
    ids: &[String],
    include_deleted_images: bool,
) -> Result<HashMap<String, String>> {
    if ids.is_empty() {
        return Ok(HashMap::new());
    }
    let sql = first_image_sql(ids.len(), include_deleted_images);
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(rusqlite::params_from_iter(ids.iter()), |r| {
        Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
    })?;
    let mut map: HashMap<String, String> = HashMap::new();
    for row in rows {
        let (pid, thumb_rel) = row?;
        map.insert(pid, thumb_rel);
    }
    Ok(map)
}

/// 主页提示词卡片背景：{promptId: 相对路径}，只取关联的**未删除**图像。
/// 返回 `images.thumbnail_path` 原值（相对数据目录），由调用方拼绝对路径（命令层给前端、
/// 自愈内部比对都基于它）。`ids` 为当前已加载块内的提示词（主页按块取，不做全量映射）。
pub fn thumbs_for(conn: &Connection, ids: &[String]) -> Result<HashMap<String, String>> {
    thumbs_map(conn, ids, false)
}

/// 回收站提示词卡片背景：取数/排序口径与 `thumbs_for` 一致，但纳入已软删的关联图像
/// （回收站特殊语义：关系还在就显示）。
pub fn thumbs_for_trashed(conn: &Connection, ids: &[String]) -> Result<HashMap<String, String>> {
    thumbs_map(conn, ids, true)
}

/// 主页提示词卡片**悬停原图预览**用的首图 id：{promptId: imageId}。
/// 与 [`thumbs_for`] 共用同一条 SQL（同排序、同跳过无缩略图、同排除软删），
/// 保证「卡片背景显示哪张图，悬停看到的就是哪张图的原图」；
/// 只取未删除图像（回收站卡片不参与悬停预览）。
pub fn first_image_ids(conn: &Connection, ids: &[String]) -> Result<HashMap<String, String>> {
    if ids.is_empty() {
        return Ok(HashMap::new());
    }
    let sql = first_image_sql(ids.len(), false);
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(rusqlite::params_from_iter(ids.iter()), |r| {
        Ok((r.get::<_, String>(0)?, r.get::<_, String>(2)?))
    })?;
    let mut map: HashMap<String, String> = HashMap::new();
    for row in rows {
        let (pid, iid) = row?;
        map.insert(pid, iid);
    }
    Ok(map)
}

/// 提示词卡片背景懒自愈的**规划数据**（短锁阶段产出）：
/// 写回所需的 before 快照 + 待校验的关联图像目标 + 「本应有背景」的提示词集合。
pub struct PromptThumbPlan {
    before: HashMap<String, String>,
    targets: Vec<thumbnail_service::ThumbTarget>,
    linked: HashSet<String>,
}

impl PromptThumbPlan {
    /// 待校验 / 生成的图像目标（交给无锁阶段，见 [`thumbnail_service::build_missing`]）。
    pub fn targets(&self) -> &[thumbnail_service::ThumbTarget] {
        &self.targets
    }
}

/// 懒自愈第一步（**短锁阶段**）：按提示词展开关联的未删除图像，取出校验目标与 before 快照。
/// 生成（解码 + 编码）与回写在无锁 / 后续短锁阶段完成，本函数只查库。
pub fn thumb_plan(
    conn: &Connection,
    ids: &[String],
) -> std::result::Result<PromptThumbPlan, String> {
    let before = thumbs_for(conn, ids).map_err(|e| e.to_string())?;
    let image_ids = related_image_ids_for_prompts(conn, ids).map_err(|e| e.to_string())?;
    let (targets, unknown) = thumbnail_service::targets_by_ids(conn, &image_ids)?;
    if !unknown.is_empty() {
        crate::log_warn!("缩略图自愈：{} 条关联图像记录已不存在", unknown.len());
    }
    let linked = linked_undeleted_prompt_ids(conn, ids).map_err(|e| e.to_string())?;
    Ok(PromptThumbPlan {
        before,
        targets,
        linked,
    })
}

/// 懒自愈第三步（**短锁阶段**）：回写关联图像的缩略图路径，再算提示词侧结果。
/// 返回与图像侧对称的 `ThumbnailEnsureResult`。
/// `missing` 为「关联了未删除图像（本应有缩略图）但最终取不到」的提示词；
/// 未关联任何图像的裸提示词不算缺失（卡片本就不需要背景图），不列入 missing。
pub fn thumb_apply(
    conn: &Connection,
    ids: &[String],
    plan: PromptThumbPlan,
    fixed: &[ThumbnailEnsureFixed],
) -> std::result::Result<thumbnail_service::ThumbnailEnsureResult, String> {
    thumbnail_service::write_paths(conn, fixed)?;
    let after = thumbs_for(conn, ids).map_err(|e| e.to_string())?;

    // 1. DB 路径发生变化的提示词（首次补齐 / 首图换了一张）
    let mut changed: Vec<ThumbnailEnsureFixed> = after
        .iter()
        .filter(|(pid, path)| plan.before.get(*pid) != Some(path))
        .map(|(id, thumbnail_path)| ThumbnailEnsureFixed {
            id: id.clone(),
            thumbnail_path: thumbnail_path.clone(),
        })
        .collect();

    // 2. 关联图像的缩略图文件被重建过的提示词（路径未变但磁盘文件重生成，before/after 比较捕获不到）
    let rebuilt_image_ids: Vec<String> = fixed.iter().map(|f| f.id.clone()).collect();
    if !rebuilt_image_ids.is_empty() {
        let rebuilt_prompt_ids =
            prompt_ids_by_image_ids(conn, &rebuilt_image_ids).map_err(|e| e.to_string())?;
        let existing_ids: HashSet<String> = changed.iter().map(|f| f.id.clone()).collect();
        for pid in &rebuilt_prompt_ids {
            if existing_ids.contains(pid) {
                continue;
            }
            if let Some(path) = after.get(pid) {
                changed.push(ThumbnailEnsureFixed {
                    id: pid.clone(),
                    thumbnail_path: path.clone(),
                });
            }
        }
    }

    // missing: 传入的提示词中，「关联了未删除图像（本应有缩略图）但 after 里取不到」的。
    let existing_pids: HashSet<&String> = after.keys().collect();
    let missing: Vec<String> = ids
        .iter()
        .filter(|pid| plan.linked.contains(*pid) && !existing_pids.contains(pid))
        .cloned()
        .collect();

    Ok(thumbnail_service::ThumbnailEnsureResult {
        fixed: changed,
        missing,
    })
}

/// 传入的提示词中，关联了至少一个未删除图像的提示词 id 集合（缩略图可能的来源）。
fn linked_undeleted_prompt_ids(
    conn: &Connection,
    prompt_ids: &[String],
) -> Result<HashSet<String>> {
    if prompt_ids.is_empty() {
        return Ok(HashSet::new());
    }
    let placeholders = vec!["?"; prompt_ids.len()].join(",");
    let sql = format!(
        "SELECT DISTINCT pir.prompt_id
         FROM prompt_image_relations pir
         JOIN images img ON img.id = pir.image_id
         WHERE pir.prompt_id IN ({placeholders}) AND img.is_deleted = 0"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(rusqlite::params_from_iter(prompt_ids.iter()), |r| r.get(0))?;
    rows.collect::<Result<Vec<String>>>()
        .map(|v| v.into_iter().collect())
}

/// 根据图像 id 列表反查关联的（未删除）提示词 id 列表。
fn prompt_ids_by_image_ids(conn: &Connection, image_ids: &[String]) -> Result<Vec<String>> {
    if image_ids.is_empty() {
        return Ok(Vec::new());
    }
    let placeholders = vec!["?"; image_ids.len()].join(",");
    let sql = format!(
        "SELECT DISTINCT pir.prompt_id
         FROM prompt_image_relations pir
         JOIN prompts p ON p.id = pir.prompt_id
         WHERE pir.image_id IN ({placeholders}) AND p.is_deleted = 0"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(rusqlite::params_from_iter(image_ids.iter()), |r| r.get(0))?;
    rows.collect()
}

/// 这些提示词（复数）关联的全部（未删除）图像 id（去重），供缩略图自愈。
fn related_image_ids_for_prompts(conn: &Connection, prompt_ids: &[String]) -> Result<Vec<String>> {
    if prompt_ids.is_empty() {
        return Ok(Vec::new());
    }
    let placeholders = vec!["?"; prompt_ids.len()].join(",");
    let sql = format!(
        "SELECT DISTINCT img.id
         FROM prompt_image_relations pir
         JOIN images img ON img.id = pir.image_id
         WHERE pir.prompt_id IN ({placeholders}) AND img.is_deleted = 0"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(rusqlite::params_from_iter(prompt_ids.iter()), |r| r.get(0))?;
    rows.collect()
}

/// 单个提示词关联的（未删除）图像 id 集合。
/// 批量版本的单元素封装：不重复 SQL，只把结果转成集合供成员判断。
pub fn related_image_ids_for_single_prompt(
    conn: &Connection,
    prompt_id: &str,
) -> std::result::Result<std::collections::HashSet<String>, AppError> {
    Ok(
        related_image_ids_for_prompts(conn, &[prompt_id.to_string()])?
            .into_iter()
            .collect(),
    )
}

/// 首图：关联顺序第一张未删除图像（`sort_order, rowid` 最小）。
pub fn first_related_image_id(
    conn: &Connection,
    prompt_id: &str,
) -> std::result::Result<Option<String>, AppError> {
    Ok(conn
        .query_row(
            "SELECT pir.image_id FROM prompt_image_relations pir
             JOIN images img ON img.id = pir.image_id
             WHERE pir.prompt_id = ?1 AND img.is_deleted = 0
             ORDER BY pir.sort_order, pir.rowid LIMIT 1",
            [prompt_id],
            |r| r.get(0),
        )
        .optional()?)
}

/// 重排提示词关联图像：按给定顺序写入 sort_order（集合必须与当前关联完全一致）。
pub fn reorder_prompt_images(
    conn: &Connection,
    prompt_id: &str,
    ordered_ids: &[String],
) -> std::result::Result<(), AppError> {
    let tx = conn.unchecked_transaction()?;
    // 与详情列表同源：只排未删除图像。软删图像的关系行保留，等恢复时维持原顺序。
    let mut current: Vec<String> = {
        let mut stmt = tx.prepare(
            "SELECT pir.image_id
             FROM prompt_image_relations pir
             JOIN images img ON img.id = pir.image_id
             WHERE pir.prompt_id = ?1 AND img.is_deleted = 0",
        )?;
        let rows = stmt.query_map(rusqlite::params![prompt_id], |r| r.get(0))?;
        rows.collect::<Result<Vec<String>>>()?
    };
    current.sort();
    let mut given = ordered_ids.to_vec();
    given.sort();
    if current.len() != ordered_ids.len() || current != given {
        crate::log_warn!(
            "reorder_prompt_images rejected: prompt_id={prompt_id} current_count={} ordered_count={} current={current:?} ordered={given:?}",
            current.len(),
            ordered_ids.len(),
        );
        if current.len() != ordered_ids.len() {
            return Err(AppError::Message("关联图像数量不一致".into()));
        }
        return Err(AppError::Message("存在不属于该提示词的图像".into()));
    }
    for (i, id) in ordered_ids.iter().enumerate() {
        tx.execute(
            "UPDATE prompt_image_relations SET sort_order = ?1
             WHERE prompt_id = ?2 AND image_id = ?3",
            rusqlite::params![i as i64, prompt_id, id],
        )?;
    }
    // 首图/顺序变化：刷新提示词与关联图像的 updated_at（与设为首图一致）
    tx.execute(
        "UPDATE prompts SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?1",
        rusqlite::params![prompt_id],
    )?;
    tx.execute(
        "UPDATE images SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id IN (
             SELECT pir.image_id
             FROM prompt_image_relations pir
             JOIN images img ON img.id = pir.image_id
             WHERE pir.prompt_id = ?1 AND img.is_deleted = 0
         )",
        rusqlite::params![prompt_id],
    )?;
    tx.commit()?;
    Ok(())
}

/// 设为首图：将关联行的 sort_order 置为当前最小值 - 1（借鉴标签组固定首位的模式）。
/// 对齐 pm 的"设为首图"：读取侧按 sort_order 升序，最小者即首图；存量全 0 数据置 -1 自然生效。
pub fn set_prompt_first_image(
    conn: &Connection,
    prompt_id: &str,
    image_id: &str,
) -> std::result::Result<(), AppError> {
    let tx = conn.unchecked_transaction()?;
    let related = tx
        .query_row(
            "SELECT 1 FROM prompt_image_relations WHERE prompt_id = ?1 AND image_id = ?2",
            rusqlite::params![prompt_id, image_id],
            |_| Ok(()),
        )
        .optional()
        .map_err(AppError::from)?;
    if related.is_none() {
        return Err(AppError::Message(format!(
            "图像 {image_id} 未关联提示词 {prompt_id}"
        )));
    }
    tx.execute(
        "UPDATE prompt_image_relations
         SET sort_order = (SELECT MIN(sort_order) - 1 FROM prompt_image_relations WHERE prompt_id = ?1)
         WHERE prompt_id = ?1 AND image_id = ?2",
        rusqlite::params![prompt_id, image_id],
    )
    .map_err(AppError::from)?;
    // 首图变化视为提示词内容变更，同步更新 updated_at（列表按时间排序时封面顺序随之生效）
    tx.execute(
        "UPDATE prompts SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?1",
        rusqlite::params![prompt_id],
    )
    .map_err(AppError::from)?;
    tx.commit()?;
    Ok(())
}

/// 取消提示词与其一张图像的关联（双向解绑）。
/// 关联变化视为两侧内容变更，同步提示词与图像的 updated_at。
pub fn remove_image(conn: &Connection, prompt_id: &str, image_id: &str) -> Result<()> {
    let tx = conn.unchecked_transaction()?;
    tx.execute(
        "DELETE FROM prompt_image_relations WHERE prompt_id = ?1 AND image_id = ?2",
        rusqlite::params![prompt_id, image_id],
    )?;
    tx.execute(
        "UPDATE prompts SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?1",
        rusqlite::params![prompt_id],
    )?;
    tx.execute(
        "UPDATE images SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?1",
        rusqlite::params![image_id],
    )?;
    tx.commit()?;
    Ok(())
}

fn row_to_prompt(row: &rusqlite::Row) -> Result<Prompt> {
    Ok(Prompt {
        id: row.get(0)?,
        title: row.get(1)?,
        content: row.get(2)?,
        content_translate: row.get(3)?,
        created_at: row.get(4)?,
        updated_at: row.get(5)?,
        is_deleted: row.get::<_, i64>(6)? != 0,
        deleted_at: row.get(7)?,
        is_favorite: row.get::<_, i64>(8)? != 0,
        is_safe: row.get::<_, i64>(9)? != 0,
        remark: row.get(10)?,
        has_vec: row.get(11)?,
    })
}

#[cfg(test)]
#[path = "prompt_service.test.rs"]
mod tests;
