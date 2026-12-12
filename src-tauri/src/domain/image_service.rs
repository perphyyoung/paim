//! 图像领域服务：承载图像存储（落盘 + 缩略图 + 入库）与查询的业务规则。
//! 领域层感知 app（用于定位数据目录）与连接访问数据，但不直接面向 IPC。
//! 命令层见 `commands::image`。

use crate::domain::image_ops::{cover_thumb, image_dimensions, THUMB_SIZE};
use crate::domain::list_query::{self, ListQuery};
use crate::domain::tag_manager::{tags_by_owner, TagDomain};
use crate::infra::error::AppError;
use rusqlite::types::Value;
use rusqlite::{Connection, OptionalExtension, Result};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};

#[derive(Debug, Serialize, Clone, specta::Type)]
pub struct Image {
    pub id: String,
    pub file_name: String,
    pub stored_name: String,
    pub relative_path: String,
    pub thumbnail_path: Option<String>,
    pub md5: Option<String>,
    pub width: Option<i64>,
    pub height: Option<i64>,
    /// 文件字节数（specta 的 BigInt 类型经 Builder 配置导出为 TS number）。
    pub file_size: i64,
    pub gen_params: String,
    pub is_deleted: bool,
    pub deleted_at: Option<String>,
    pub is_favorite: bool,
    pub is_safe: bool,
    pub created_at: String,
    pub updated_at: String,
    pub remark: String,
    /// 相似度向量是否已建立（`vec IS NOT NULL`）：详情页展示索引状态
    pub has_vec: bool,
}

#[derive(Debug, Serialize, Clone, specta::Type)]
pub struct ImageImportResult {
    pub image: Image,
    pub is_duplicate: bool,
}

#[derive(Debug, Serialize, Clone, specta::Type)]
pub struct ImageImportError {
    pub path: String,
    pub message: String,
}

#[derive(Debug, Serialize, Clone, specta::Type)]
pub struct ImageImportBatchResult {
    pub results: Vec<ImageImportResult>,
    pub errors: Vec<ImageImportError>,
}

/// 主页/回收站/选图列表的卡片投影：详情才用的重字段（stored_name/relative_path/
/// md5/gen_params）不出库，降低万级列表的内存与序列化开销（todo P3）。
/// `stored_name` 仅后台拼路径与排序键使用，前端显示一律用 file_name。
#[derive(Debug, Serialize, Clone, specta::Type)]
pub struct ImageCard {
    pub id: String,
    pub file_name: String,
    pub thumbnail_path: Option<String>,
    pub width: Option<i64>,
    pub height: Option<i64>,
    /// 文件字节数（specta 的 BigInt 类型经 Builder 配置导出为 TS number）。
    pub file_size: i64,
    pub is_favorite: bool,
    pub is_safe: bool,
    pub remark: String,
    pub created_at: String,
    pub updated_at: String,
    pub deleted_at: Option<String>,
    /// 相似度向量是否已建立（`vec IS NOT NULL`）：卡片/详情数据自带索引状态，无额外查询
    pub has_vec: bool,
}

/// 分页图像列表：items 为本页图像，total 为总数（供「图像选择界面」信息栏使用）。
#[derive(Debug, Serialize, Clone, specta::Type)]
pub struct PaginatedImages {
    pub items: Vec<ImageCard>,
    pub total: i64,
    /// 搜索正则在进入 SQL 前就判定非法：本次返回空结果，前端据此提示「非法正则」而非「无匹配」
    pub invalid_regex: bool,
    /// 图像选择界面：被排除的「当前提示词已关联」数量（主页恒为 0）
    pub excluded: usize,
}

#[derive(Debug, Serialize, Clone, specta::Type)]
pub struct LinkedPrompt {
    pub id: String,
    pub title: String,
    pub content: String,
    pub content_translate: String,
    pub remark: String,
    pub is_favorite: bool,
    pub is_safe: bool,
    /// 相似度向量是否已建立（`vec IS NOT NULL`）：详情关联提示词的检索入口据此决定是否可点
    pub has_vec: bool,
    pub tags: Vec<String>,
}

/// 支持导入的图像格式扩展名（小写）。唯一定义处：
/// `select_images` 对话框过滤、导入校验（ext_ok）与解码失败报错文案均由此派生；
/// README 的「支持的图像格式」矩阵为文档，需手动同步。
pub const SUPPORTED_EXT: &[&str] = &[
    "png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "tif", "tiff",
];

fn ext_ok(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|e| SUPPORTED_EXT.contains(&e.to_lowercase().as_str()))
        .unwrap_or(false)
}

/// 复制源图到 images/<年月>/（stored_name 与 pm 一致，为 "{id}{ext}"），
/// 生成 200×200 居中裁剪的 jpeg 缩略图到 thumbnails/<年月>/thumb_{id}.jpg，入库，返回记录。
/// 返回 `(记录, 是否重复)`：重复时复用已存在记录且不落新文件。
///
/// 单条导入 = 四个阶段串联（批量入口在命令层按阶段交错执行，避免整批重活都在锁内）：
/// 无锁哈希 → 短锁去重 → 无锁落盘/缩略图 → 短锁入库。
pub fn import(
    conn: &Connection,
    app: &tauri::AppHandle,
    source: &str,
) -> rusqlite::Result<(Image, bool)> {
    import_with(
        conn,
        &crate::infra::db::images_dir(app),
        &crate::infra::db::thumbnails_dir(app),
        source,
    )
}

/// import 的路径注入版（供测试），四阶段串联，行为与改造前一致。
pub(crate) fn import_with(
    conn: &Connection,
    images_dir: &Path,
    thumbnails_dir: &Path,
    source: &str,
) -> rusqlite::Result<(Image, bool)> {
    let (path, md5) = prepare_source(source)?;
    if let Some(existing) = dedupe_by_md5(conn, &md5)? {
        return Ok((existing, true));
    }
    let prepared = prepare_files(images_dir, thumbnails_dir, &path, &md5)?;
    insert_prepared(conn, prepared)
}

/// 无锁阶段 A：校验源文件并计算内容哈希（读文件，不碰库）。
/// 校验口径与改造前一致：文件必须存在、扩展名在支持列表内。
pub(crate) fn prepare_source(source: &str) -> rusqlite::Result<(PathBuf, String)> {
    let path = PathBuf::from(source);
    if !path.is_file() {
        return Err(rusqlite::Error::InvalidParameterName(
            "源文件不存在".to_string(),
        ));
    }
    if !ext_ok(&path) {
        return Err(rusqlite::Error::InvalidParameterName(
            "不支持的图片格式".to_string(),
        ));
    }
    let md5 = file_md5(&path)?;
    Ok((path, md5))
}

/// 短锁阶段 B：按 md5 去重（含回收站记录，命中即恢复），返回已存在的记录。
pub(crate) fn dedupe_by_md5(conn: &Connection, md5: &str) -> rusqlite::Result<Option<Image>> {
    let Some(existing) = find_by_md5(conn, md5)? else {
        return Ok(None);
    };
    if existing.is_deleted {
        return Ok(Some(
            restore(conn, &existing.id)?.ok_or(rusqlite::Error::QueryReturnedNoRows)?,
        ));
    }
    Ok(Some(existing))
}

/// 无锁预处理产物：文件已落盘、缩略图已生成，只差入库。
/// 入库失败或撞上并发重复时，调用方可用里面的绝对路径清理刚落下的文件。
pub(crate) struct PreparedImport {
    pub id: String,
    pub stored_name: String,
    pub file_name: String,
    pub relative_path: String,
    pub thumbnail_path: Option<String>,
    pub md5: String,
    pub width: Option<i64>,
    pub height: Option<i64>,
    pub file_size: i64,
    /// 落盘的原图绝对路径（入库失败时清理）
    pub dest: PathBuf,
    /// 落盘的缩略图绝对路径（入库失败时清理）
    pub thumb_abs: Option<PathBuf>,
}

impl PreparedImport {
    /// 丢弃本次预处理落下的文件（入库失败 / 撞上并发重复时调用）。
    fn discard_files(&self) {
        let _ = std::fs::remove_file(&self.dest);
        if let Some(thumb) = &self.thumb_abs {
            let _ = std::fs::remove_file(thumb);
        }
    }
}

/// 无锁阶段 C：解码校验 → 复制入库文件 → 生成缩略图（重 IO，不碰库）。
/// 先解码再落盘：拒绝扩展名伪装或损坏的文件（静默入库会让卡片背景整批失效）。
pub(crate) fn prepare_files(
    images_dir: &Path,
    thumbnails_dir: &Path,
    source: &Path,
    md5: &str,
) -> rusqlite::Result<PreparedImport> {
    // 先只读头部拿尺寸（不解码像素）；真正解码发生在生成缩略图那一步，失败一律拒绝入库
    let (width, height) = image_dimensions(source).map_err(|e| {
        rusqlite::Error::InvalidParameterName(format!(
            "无法解析图像文件（可能已损坏或为不支持的格式；当前支持 {}，AVIF/HEIC/SVG 请先转换）: {e}",
            SUPPORTED_EXT.join(" / ")
        ))
    })?;

    std::fs::create_dir_all(images_dir).map_err(io_to_sql)?;
    std::fs::create_dir_all(thumbnails_dir).map_err(io_to_sql)?;

    let md = std::fs::metadata(source).map_err(io_to_sql)?;
    let file_size = md.len() as i64;

    // 6 位年月子目录：images/YYYYMM/
    let yyyymm = unix_to_yyyymm(
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs() as i64,
    );
    let month_dir = images_dir.join(&yyyymm);
    std::fs::create_dir_all(&month_dir).map_err(io_to_sql)?;

    let ext = source
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("png")
        .to_lowercase();
    // stored_name 与 pm 一致："{imageId}{ext}"，缩略图随之命名
    let id = crate::infra::db::gen_id(crate::infra::db::IMAGE_ID_PREFIX);
    let stored_name = format!("{id}.{ext}");
    let dest = month_dir.join(&stored_name);
    std::fs::copy(source, &dest).map_err(io_to_sql)?;

    // 生成居中裁剪的方图缩略图：解码与裁剪在 cover_thumb 内一次完成（WebP 走解码器内缩放）
    let thumb = cover_thumb(source, THUMB_SIZE).map_err(|e| {
        rusqlite::Error::InvalidParameterName(format!(
            "无法解析图像文件（可能已损坏或为不支持的格式；当前支持 {}，AVIF/HEIC/SVG 请先转换）: {e}",
            SUPPORTED_EXT.join(" / ")
        ))
    })?;
    let (thumb_abs_out, thumbnail_path) = {
        let thumb_name = format!("thumb_{id}.jpg");
        let thumb_month_dir = thumbnails_dir.join(&yyyymm);
        std::fs::create_dir_all(&thumb_month_dir).map_err(io_to_sql)?;
        let thumb_abs = thumb_month_dir.join(&thumb_name);
        if let Err(e) = thumb.save(&thumb_abs) {
            let _ = std::fs::remove_file(&dest);
            return Err(rusqlite::Error::ToSqlConversionFailure(Box::new(
                std::io::Error::new(std::io::ErrorKind::Other, format!("生成缩略图失败: {e}")),
            )));
        }
        (
            Some(thumb_abs) as Option<PathBuf>,
            Some(format!("thumbnails/{yyyymm}/{thumb_name}")),
        )
    };

    let file_name = source
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or(&stored_name)
        .to_string();
    Ok(PreparedImport {
        relative_path: format!("images/{yyyymm}/{stored_name}"),
        id,
        stored_name,
        file_name,
        thumbnail_path,
        md5: md5.to_string(),
        width: Some(width as i64),
        height: Some(height as i64),
        file_size,
        dest,
        thumb_abs: thumb_abs_out,
    })
}

/// 短锁阶段 D：入库。唯一 md5 冲突（并发导入同一文件）时丢弃刚落下的文件并复用已有记录。
pub(crate) fn insert_prepared(
    conn: &Connection,
    prepared: PreparedImport,
) -> rusqlite::Result<(Image, bool)> {
    let result = conn.execute(
        "INSERT INTO images(id, file_name, stored_name, relative_path, thumbnail_path, md5, width, height, file_size)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        rusqlite::params![
            prepared.id,
            prepared.file_name,
            prepared.stored_name,
            prepared.relative_path,
            prepared.thumbnail_path,
            prepared.md5,
            prepared.width,
            prepared.height,
            prepared.file_size
        ],
    );
    if let Err(e) = result {
        prepared.discard_files();
        // 并发导入同一内容：md5 唯一约束挡下，回退为「已存在」语义
        if let Some(existing) = dedupe_by_md5(conn, &prepared.md5)? {
            return Ok((existing, true));
        }
        return Err(e);
    }
    let new_img = get_by_id(conn, &prepared.id)?.ok_or(rusqlite::Error::QueryReturnedNoRows)?;
    Ok((new_img, false))
}

/// 拼接搜索/标签的 WHERE 条件子句与参数（search 匹配文件名/备注/标签名，tag 需存在同名标签关联）。
/// `mode` 决定子串 LIKE 还是正则 REGEXP（后者见 `infra::regexp`）。
fn filter_sql_with_mode(
    search: Option<&str>,
    tag: Option<&str>,
    mode: list_query::SearchMode,
) -> (String, Vec<String>) {
    let mut clauses = String::new();
    let mut params = Vec::new();
    let search = search.unwrap_or("").trim();
    if !search.is_empty() {
        match mode {
            list_query::SearchMode::Substring => {
                // ESCAPE '\' 配合 escape_like：否则用户输入单个 % 会匹配全部、_ 匹配任意单字符
                clauses.push_str(
                    " AND (file_name LIKE ? ESCAPE '\\' OR remark LIKE ? ESCAPE '\\' OR EXISTS (SELECT 1 FROM image_tag_relations r2 JOIN image_tags t2 ON t2.id = r2.tag_id WHERE r2.image_id = images.id AND t2.name LIKE ? ESCAPE '\\'))",
                );
                let like = format!("%{}%", crate::infra::text_utils::escape_like(search));
                params.push(like.clone());
                params.push(like.clone());
                params.push(like);
            }
            list_query::SearchMode::Regex => {
                // 语法同提示词侧（Rust regex，无 lookaround）：整词写 `\bsole\b`
                clauses.push_str(
                    " AND (file_name REGEXP ? OR remark REGEXP ? OR EXISTS (SELECT 1 FROM image_tag_relations r2 JOIN image_tags t2 ON t2.id = r2.tag_id WHERE r2.image_id = images.id AND t2.name REGEXP ?))",
                );
                for _ in 0..3 {
                    params.push(search.to_string());
                }
            }
        }
    }
    let tag = tag.unwrap_or("").trim();
    if !tag.is_empty() {
        clauses.push_str(
            " AND EXISTS (SELECT 1 FROM image_tag_relations r JOIN image_tags t ON t.id = r.tag_id WHERE r.image_id = images.id AND t.name = ?)",
        );
        params.push(tag.to_string());
    }
    (clauses, params)
}

/// 子串模式（默认）：`list` / `count` 等旧调用方保持原签名
fn filter_sql(search: Option<&str>, tag: Option<&str>) -> (String, Vec<String>) {
    filter_sql_with_mode(search, tag, list_query::SearchMode::Substring)
}

/// 非软删除图像列表；search/tag 参与 SQL 过滤，limit 为 Some(n) 时只取前 n 张（按创建时间倒序）。
pub fn list(
    conn: &Connection,
    search: Option<&str>,
    tag: Option<&str>,
    limit: Option<i64>,
) -> rusqlite::Result<Vec<ImageCard>> {
    let (clauses, mut params) = filter_sql(search, tag);
    let mut sql = format!(
        "SELECT {CARD_COLS}
         FROM images WHERE is_deleted = 0{clauses} ORDER BY created_at DESC, id DESC"
    );
    if let Some(n) = limit {
        sql.push_str(" LIMIT ?");
        params.push(n.to_string());
    }
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(rusqlite::params_from_iter(params), row_to_card)?;
    rows.collect()
}

/// 非软删除图像总数（与 list 相同的搜索/标签条件；分页信息栏用）。
pub fn count(conn: &Connection, search: Option<&str>, tag: Option<&str>) -> rusqlite::Result<i64> {
    let (clauses, params) = filter_sql(search, tag);
    let sql = format!("SELECT COUNT(*) FROM images WHERE is_deleted = 0{clauses}");
    conn.query_row(&sql, rusqlite::params_from_iter(params), |r| r.get(0))
}

/// 卡片投影列：与 `ImageCard` 字段一一对应，顺序即 `row_to_card` 的取列顺序。
const CARD_COLS: &str = "id, file_name, thumbnail_path, width, height, file_size, is_favorite, is_safe, remark, created_at, updated_at, deleted_at, vec IS NOT NULL";

fn row_to_card(r: &rusqlite::Row) -> rusqlite::Result<ImageCard> {
    Ok(ImageCard {
        id: r.get(0)?,
        file_name: r.get(1)?,
        thumbnail_path: r.get(2)?,
        width: r.get(3)?,
        height: r.get(4)?,
        file_size: r.get(5)?,
        is_favorite: r.get(6)?,
        is_safe: r.get(7)?,
        remark: r.get(8)?,
        created_at: r.get(9)?,
        updated_at: r.get(10)?,
        deleted_at: r.get(11)?,
        has_vec: r.get(12)?,
    })
}

/// 按给定 id 列表取卡片投影，返回顺序与入参一致（缺失 / 已删除的 id 跳过）。
/// 供「按 id 渲染卡片」的场景使用，如相似度检索结果。
pub fn cards_by_ids(conn: &Connection, ids: &[String]) -> Result<Vec<ImageCard>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT {CARD_COLS} FROM images WHERE id = ?1 AND is_deleted = 0"
    ))?;
    let mut out = Vec::with_capacity(ids.len());
    for id in ids {
        let mut rows = stmt.query(rusqlite::params![id])?;
        if let Some(row) = rows.next()? {
            out.push(row_to_card(row)?);
        }
    }
    Ok(out)
}

/// 排序键白名单 → 列名（未命中回落 `created_at`）。
/// 时间列按 ISO 8601 UTC 字符串排序：paim 原生与 pm 导入（经 `normalize_ts`）均为该格式，字典序即时间序。
fn sort_column(sort: &str) -> &'static str {
    match sort {
        "updatedAt" => "updated_at",
        "fileSize" => "file_size",
        // 按显示名（原始文件名）排序，与搜索口径一致；stored_name 是落盘名（{id}{ext}）
        "fileName" => "file_name",
        "width" => "COALESCE(width, 0)",
        "height" => "COALESCE(height, 0)",
        _ => "created_at",
    }
}

/// 分页查询的 WHERE 片段与绑定值：search（file_name / remark / 标签名）+ 所选标签（AND）+ 反选。
/// 特殊标签落成 SQL 条件，普通标签落成 EXISTS 子查询；反选时整体取 NOT。
fn page_filter(q: &ListQuery) -> (String, Vec<Value>) {
    let mut sql = String::new();
    let mut params: Vec<Value> = Vec::new();

    // search 复用 filter_sql_with_mode；标签部分由下方 tags 统一处理，故传 None
    let (search_sql, search_params) = filter_sql_with_mode(Some(&q.search), None, q.search_mode);
    sql.push_str(&search_sql);
    params.extend(list_query::to_values(search_params));

    let mut conds: Vec<String> = Vec::new();
    for raw in &q.tags {
        let name = raw.trim();
        if name.is_empty() {
            continue;
        }
        match name {
            list_query::SP_FAVORITE => conds.push("is_favorite = 1".to_string()),
            list_query::SP_UNREFERENCED => conds.push(
                // 不相关子查询：SQLite 只物化一次再逐行查，逐行相关子查询会退化到分钟级
                "images.id NOT IN (SELECT pir.image_id FROM prompt_image_relations pir \
                 JOIN prompts p ON p.id = pir.prompt_id AND p.is_deleted = 0)"
                    .to_string(),
            ),
            list_query::SP_MULTI_REF => conds.push(
                "images.id IN (SELECT pir.image_id FROM prompt_image_relations pir \
                 JOIN prompts p ON p.id = pir.prompt_id AND p.is_deleted = 0 \
                 GROUP BY pir.image_id HAVING COUNT(*) > 1)"
                    .to_string(),
            ),
            list_query::SP_NO_TAG => conds.push(
                "NOT EXISTS (SELECT 1 FROM image_tag_relations r WHERE r.image_id = images.id)"
                    .to_string(),
            ),
            // 无向＝未建立相似度向量；与设置页增量索引的待处理集合（similarity_service::pending）同集
            list_query::SP_NO_VEC => conds.push("vec IS NULL".to_string()),
            list_query::SP_SAFE => conds.push("is_safe = 1".to_string()),
            list_query::SP_UNSAFE => conds.push("is_safe = 0".to_string()),
            other => {
                conds.push(
                    "EXISTS (SELECT 1 FROM image_tag_relations r JOIN image_tags t ON t.id = r.tag_id WHERE r.image_id = images.id AND t.name = ?)"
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
/// 与前端「块拉取」配套：一次只取 `limit` 条，`total` 用来撑起滚动条与占位数量。
pub fn list_page(conn: &Connection, q: &ListQuery) -> Result<PaginatedImages> {
    // 正则模式先校验：非法直接返回空结果 + 标记（不做全表扫描；前端显示「非法正则」而非「无匹配」）
    if regex_invalid(q) {
        return Ok(PaginatedImages {
            items: Vec::new(),
            total: 0,
            invalid_regex: true,
            excluded: 0,
        });
    }
    if list_query::is_random(&q.sort) {
        let (filter, params) = page_filter(q);
        return list_query::random_paged(
            conn,
            q,
            "images",
            CARD_COLS,
            &filter,
            &params,
            &|row| {
                let card = row_to_card(row)?;
                Ok((card.id.clone(), card))
            },
            |items, total, invalid_regex| PaginatedImages {
                items,
                total,
                invalid_regex,
                excluded: 0,
            },
        );
    }
    let (filter, mut params) = page_filter(q);
    let total: i64 = conn.query_row(
        &format!("SELECT COUNT(*) FROM images WHERE is_deleted = 0{filter}"),
        rusqlite::params_from_iter(params.iter()),
        |r| r.get(0),
    )?;

    let sql = format!(
        "SELECT {CARD_COLS} FROM images WHERE is_deleted = 0{filter}
         ORDER BY {} {}, id {} LIMIT ? OFFSET ?",
        sort_column(&q.sort),
        list_query::order_dir(q.desc),
        list_query::order_dir(q.desc)
    );
    params.push(Value::Integer(list_query::clamp_limit(q.limit)));
    params.push(Value::Integer(list_query::clamp_offset(q.offset)));
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(rusqlite::params_from_iter(params.iter()), row_to_card)?;
    Ok(PaginatedImages {
        items: rows.collect::<Result<Vec<_>>>()?,
        total,
        invalid_regex: false,
        excluded: 0,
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
        return list_query::random_ids(conn, q, "images", &filter, &params);
    }
    let (filter, params) = page_filter(q);
    let sql = format!(
        "SELECT id FROM images WHERE is_deleted = 0{filter}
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

/// 特殊标签命中数（基于全部未删除图像，不含搜索 / 标签条件，与前端 specialCounts 口径一致）。
/// 引用计数不走逐行相关子查询（含 JOIN prompts 的相关子查询万级数据下退化到分钟级，
/// 详见 statistics_service::image_special_tags_counts 同款修复），改派生表聚合：10000 图 90ms。
pub fn special_tags_counts(conn: &Connection) -> Result<HashMap<String, i64>> {
    let sql = "SELECT
       COUNT(CASE WHEN i.is_favorite = 1 THEN 1 END),
       COUNT(CASE WHEN COALESCE(pr.cnt, 0) = 0 THEN 1 END),
       COUNT(CASE WHEN COALESCE(pr.cnt, 0) > 1 THEN 1 END),
       COUNT(CASE WHEN i.is_safe = 1 THEN 1 END),
       COUNT(CASE WHEN i.is_safe = 0 THEN 1 END),
       COUNT(CASE WHEN COALESCE(tr.cnt, 0) = 0 THEN 1 END),
       COUNT(CASE WHEN i.vec IS NULL THEN 1 END)
     FROM images i
     LEFT JOIN (SELECT pir.image_id, COUNT(*) cnt
                FROM prompt_image_relations pir
                JOIN prompts p ON p.id = pir.prompt_id AND p.is_deleted = 0
                GROUP BY pir.image_id) pr ON pr.image_id = i.id
     LEFT JOIN (SELECT itr.image_id, COUNT(*) cnt
                FROM image_tag_relations itr
                GROUP BY itr.image_id) tr ON tr.image_id = i.id
     WHERE i.is_deleted = 0";
    let (fav, unref, multi, safe, unsafe_, no_tag, no_vec) = conn.query_row(sql, [], |r| {
        Ok((
            r.get::<_, i64>(0)?,
            r.get::<_, i64>(1)?,
            r.get::<_, i64>(2)?,
            r.get::<_, i64>(3)?,
            r.get::<_, i64>(4)?,
            r.get::<_, i64>(5)?,
            r.get::<_, i64>(6)?,
        ))
    })?;
    let mut m = HashMap::new();
    m.insert(list_query::SP_FAVORITE.to_string(), fav);
    m.insert(list_query::SP_UNREFERENCED.to_string(), unref);
    m.insert(list_query::SP_MULTI_REF.to_string(), multi);
    m.insert(list_query::SP_SAFE.to_string(), safe);
    m.insert(list_query::SP_UNSAFE.to_string(), unsafe_);
    m.insert(list_query::SP_NO_TAG.to_string(), no_tag);
    m.insert(list_query::SP_NO_VEC.to_string(), no_vec);
    Ok(m)
}

/// 回收站列表（软删除的图像）。
pub fn list_trashed(conn: &Connection) -> rusqlite::Result<Vec<ImageCard>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT {CARD_COLS}
         FROM images WHERE is_deleted = 1 ORDER BY deleted_at DESC, id DESC"
    ))?;
    let rows = stmt.query_map([], row_to_card)?;
    rows.collect()
}

/// 删除到回收站（软删除）：标记为已删除，保留文件以便恢复。
/// 软删除是明显的更新操作，同步刷新 updated_at；关联提示词的「关联图像」列表会因
/// is_deleted 过滤少一条（隐式解绑，与 purge 语义一致），同步刷对方 updated_at。
pub fn soft_delete(conn: &Connection, id: &str) -> rusqlite::Result<Option<Image>> {
    let tx = conn.unchecked_transaction()?;
    tx.execute(
        "UPDATE images
         SET is_deleted = 1,
             deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'),
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id = ?1",
        rusqlite::params![id],
    )?;
    tx.execute(
        "UPDATE prompts SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id IN (SELECT prompt_id FROM prompt_image_relations WHERE image_id = ?1)",
        rusqlite::params![id],
    )?;
    tx.commit()?;
    get_by_id(conn, id)
}

/// 恢复软删除的图像。恢复是明显的更新操作，同步刷新 updated_at；
/// 关联提示词视为隐式重新关联，一并刷新对方 updated_at。
pub fn restore(conn: &Connection, id: &str) -> rusqlite::Result<Option<Image>> {
    let tx = conn.unchecked_transaction()?;
    tx.execute(
        "UPDATE images
         SET is_deleted = 0, deleted_at = NULL,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id = ?1",
        rusqlite::params![id],
    )?;
    tx.execute(
        "UPDATE prompts SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id IN (SELECT prompt_id FROM prompt_image_relations WHERE image_id = ?1)",
        rusqlite::params![id],
    )?;
    tx.commit()?;
    get_by_id(conn, id)
}

/// 批量操作结果：成功数与失败数。
#[derive(Debug, Serialize, Clone, specta::Type)]
pub struct TrashBatchResult {
    pub count: usize,
    pub failures: usize,
}

/// 恢复全部回收站图像，返回恢复数量。恢复是明显的更新操作，同步刷新 updated_at；
/// 关联提示词视为隐式重新关联，一并刷新对方 updated_at。
/// 先刷后恢复：恢复完成后无法区分哪些图像刚被恢复，会误刷无关提示词。
pub fn restore_all(conn: &Connection) -> rusqlite::Result<usize> {
    let tx = conn.unchecked_transaction()?;
    tx.execute(
        "UPDATE prompts SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id IN (SELECT pir.prompt_id FROM prompt_image_relations pir
                      JOIN images i ON i.id = pir.image_id WHERE i.is_deleted = 1)",
        [],
    )?;
    let count = tx.execute(
        "UPDATE images
         SET is_deleted = 0, deleted_at = NULL,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE is_deleted = 1",
        [],
    )?;
    tx.commit()?;
    Ok(count)
}

/// 清空回收站：逐项彻底删除（含磁盘原图与缩略图），逐项容错。
pub fn empty_trash(conn: &Connection, app: &tauri::AppHandle) -> TrashBatchResult {
    let ids: Vec<String> = match list_trashed(conn) {
        Ok(items) => items.into_iter().map(|i| i.id).collect(),
        Err(_) => {
            return TrashBatchResult {
                count: 0,
                failures: 0,
            }
        }
    };
    let mut result = TrashBatchResult {
        count: 0,
        failures: 0,
    };
    for id in ids {
        match purge(conn, app, &id) {
            Ok(_) => result.count += 1,
            Err(_) => result.failures += 1,
        }
    }
    result
}

/// 更新图像详情字段（文件名、备注、收藏、安全评级）。仅更新传入 `Some` 的字段，未传的字段不动。
/// 非空校验（文件名必填）与逐字段脏检查由前端负责，前端只把真正变化的字段传进来；后端不再校验、不再比较。
/// `Some("")` 表示显式清空（备注允许），与「不更新」的 `None` 语义区分。
pub fn update_detail(
    conn: &Connection,
    id: &str,
    file_name: Option<&str>,
    remark: Option<&str>,
    is_favorite: Option<bool>,
    is_safe: Option<bool>,
) -> std::result::Result<Option<Image>, AppError> {
    let mut sets: Vec<String> = Vec::new();
    let mut params: Vec<Box<dyn rusqlite::types::ToSql>> = Vec::new();
    if let Some(v) = file_name {
        sets.push("file_name = ?".into());
        params.push(Box::new(v.trim().to_string()));
    }
    if let Some(v) = remark {
        sets.push("remark = ?".into());
        params.push(Box::new(v.to_string()));
    }
    if let Some(v) = is_favorite {
        sets.push("is_favorite = ?".into());
        params.push(Box::new(if v { 1 } else { 0 }));
    }
    if let Some(v) = is_safe {
        sets.push("is_safe = ?".into());
        params.push(Box::new(if v { 1 } else { 0 }));
    }

    // 没有任何字段需要更新：不写库，updated_at 保持不变
    if sets.is_empty() {
        return Ok(get_by_id(conn, id)?);
    }

    sets.push("updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')".into());
    let sql = format!("UPDATE images SET {} WHERE id = ?", sets.join(", "));
    params.push(Box::new(id.to_string()));

    let mut stmt = conn.prepare(&sql)?;
    let param_refs: Vec<&dyn rusqlite::types::ToSql> = params.iter().map(|b| b.as_ref()).collect();
    stmt.execute(param_refs.as_slice())?;
    Ok(get_by_id(conn, id)?)
}

/// 彻底删除：删除磁盘原图与缩略图并移除记录，不可恢复。
/// 级联删除的 prompt_image_relations 视为隐式解绑，同步刷新关联提示词的 updated_at。
pub fn purge(conn: &Connection, app: &tauri::AppHandle, id: &str) -> rusqlite::Result<()> {
    purge_with(conn, &crate::infra::db::data_dir(app), id)
}

/// purge 的路径注入版（供测试），app 依赖仅用于定位数据目录。
pub(crate) fn purge_with(conn: &Connection, data_dir: &Path, id: &str) -> rusqlite::Result<()> {
    let row: Option<(Option<String>, Option<String>)> = conn
        .query_row(
            "SELECT relative_path, thumbnail_path FROM images WHERE id = ?1",
            rusqlite::params![id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;

    if let Some((rel, thumb)) = row {
        if let Some(rel) = rel {
            let _ = std::fs::remove_file(crate::infra::db::data_path(data_dir, &rel));
        }
        if let Some(thumb) = thumb {
            let _ = std::fs::remove_file(crate::infra::db::data_path(data_dir, &thumb));
        }
        let tx = conn.unchecked_transaction()?;
        let related_prompt_ids: Vec<String> = {
            let mut stmt =
                tx.prepare("SELECT prompt_id FROM prompt_image_relations WHERE image_id = ?1")?;
            let rows = stmt.query_map(rusqlite::params![id], |r| r.get(0))?;
            rows.collect::<rusqlite::Result<Vec<String>>>()?
        };
        tx.execute("DELETE FROM images WHERE id = ?1", rusqlite::params![id])?;
        if !related_prompt_ids.is_empty() {
            let placeholders = vec!["?"; related_prompt_ids.len()].join(",");
            tx.execute(
                &format!(
                    "UPDATE prompts SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
                     WHERE id IN ({placeholders})"
                ),
                rusqlite::params_from_iter(related_prompt_ids.iter()),
            )?;
        }
        tx.commit()?;
    }
    Ok(())
}

pub fn get_by_id(conn: &Connection, id: &str) -> rusqlite::Result<Option<Image>> {
    let mut stmt = conn.prepare(
        "SELECT id, file_name, stored_name, relative_path, thumbnail_path, md5, width, height, file_size, gen_params, is_deleted, deleted_at, is_favorite, is_safe, created_at, updated_at, remark, vec IS NOT NULL
         FROM images WHERE id = ?1",
    )?;
    let mut rows = stmt.query_map(rusqlite::params![id], row_to_image)?;
    rows.next().transpose()
}

fn find_by_md5(conn: &Connection, md5: &str) -> rusqlite::Result<Option<Image>> {
    let mut stmt = conn.prepare(
        "SELECT id, file_name, stored_name, relative_path, thumbnail_path, md5, width, height, file_size, gen_params, is_deleted, deleted_at, is_favorite, is_safe, created_at, updated_at, remark, vec IS NOT NULL
         FROM images WHERE md5 = ?1",
    )?;
    let mut rows = stmt.query_map(rusqlite::params![md5], row_to_image)?;
    rows.next().transpose()
}

/// 替换结果：SameImage 表示新图与旧图为同一张（MD5 相同），无需替换。
#[derive(Debug, Serialize, Clone, specta::Type)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ImageReplaceOutcome {
    SameImage,
    Replaced {
        image: Image,
        related_prompt_ids: Vec<String>,
    },
}

/// 替换图像（对齐 pm）：
/// 1. 新图走标准入库管线（复用 import：格式校验、MD5 去重、缩略图）
/// 2. 新图与旧图为同一张（MD5 命中复用旧 id）→ SameImage
/// 3. 否则事务内软删旧图、迁移提示词/标签关联、迁移 remark/is_favorite/is_safe、
///    更新新图与关联提示词的 updated_at；旧图进回收站可恢复，物理文件保留。
pub fn replace_image(
    conn: &Connection,
    app: &tauri::AppHandle,
    old_id: &str,
    source: &str,
) -> std::result::Result<ImageReplaceOutcome, AppError> {
    replace_image_with(
        conn,
        &crate::infra::db::images_dir(app),
        &crate::infra::db::thumbnails_dir(app),
        old_id,
        source,
    )
}

/// replace_image 的路径注入版（供测试）：短锁校验 → 导入四阶段 → 短锁迁移。
pub(crate) fn replace_image_with(
    conn: &Connection,
    images_dir: &Path,
    thumbnails_dir: &Path,
    old_id: &str,
    source: &str,
) -> std::result::Result<ImageReplaceOutcome, AppError> {
    replace_ensure_old(conn, old_id)?;
    let (new_img, is_duplicate) =
        import_with(conn, images_dir, thumbnails_dir, source).map_err(AppError::from)?;
    if is_duplicate && new_img.id == old_id {
        return Ok(ImageReplaceOutcome::SameImage);
    }
    replace_commit(conn, old_id, &new_img)
}

/// 短锁阶段：取旧图原图绝对路径并校验必须是 PNG（结果交给无锁压缩）。
pub(crate) fn png_source_path(
    conn: &Connection,
    data_dir: &Path,
    old_id: &str,
) -> Result<(PathBuf, String), AppError> {
    let (relative_path, file_name): (String, String) = conn
        .query_row(
            "SELECT relative_path, file_name FROM images WHERE id = ?1 AND is_deleted = 0",
            [old_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?
        .ok_or_else(|| AppError::Message(format!("图像 {old_id} 不存在或已在回收站")))?;
    // relative_path 相对**数据目录**（形如 images/202610/x.png），不能再用 images_dir 拼
    let source = crate::infra::db::data_path(data_dir, &relative_path);
    if !source
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case("png"))
    {
        return Err(AppError::Message("仅支持 PNG 图像".into()));
    }
    Ok((source, file_name))
}

/// 无锁阶段：PNG → 有损 WebP（quality=100 / method=6），workflow 写入 EXIF。
/// 返回临时文件路径（调用方替换完成后删除）。CPU 密集，必须在阻塞池执行、不持 DB 锁。
pub(crate) fn compress_png_to_webp(source: &Path, display_name: &str) -> Result<PathBuf, AppError> {
    let bytes = std::fs::read(source)?;
    let workflow = png_workflow_text(&bytes);
    let img = image::load_from_memory_with_format(&bytes, image::ImageFormat::Png)
        .map_err(|e| AppError::Message(format!("解码 PNG 失败：{e}")))?;
    let rgba = img.to_rgba8();
    let encoder = webp::Encoder::from_rgba(&rgba, rgba.width(), rgba.height());
    // 与 png2webp.py 对齐：quality=100、有损、method=6（最慢、压缩率最高）
    let mut config = webp::WebPConfig::new()
        .map_err(|e| AppError::Message(format!("WebP 编码器初始化失败：{e:?}")))?;
    config.quality = 100.0;
    config.lossless = 0;
    config.method = 6;
    let webp_data = encoder
        .encode_advanced(&config)
        .map_err(|e| AppError::Message(format!("WebP 编码失败：{e:?}")))?;
    // 新图显示名 = paim-{原显示名去扩展名}.webp（用用户可见名，不用无意义的落盘名）
    let stem = Path::new(display_name)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("image");
    let tmp = std::env::temp_dir().join(format!("paim-{}.webp", sanitize_file_stem(stem)));
    std::fs::write(&tmp, &*webp_data)?;
    if let Some(wf) = workflow {
        if let Err(e) = write_webp_workflow(&tmp, &wf) {
            let _ = std::fs::remove_file(&tmp);
            return Err(e);
        }
    }
    Ok(tmp)
}

/// 文件名片段清洗：替换 Windows 非法字符，避免临时文件创建失败；空名回退 image。
fn sanitize_file_stem(stem: &str) -> String {
    let cleaned: String = stem
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '_',
            _ => c,
        })
        .collect();
    let trimmed = cleaned.trim_matches(|c: char| c.is_whitespace() || c == '.');
    if trimmed.is_empty() {
        "image".to_string()
    } else {
        trimmed.to_string()
    }
}

/// 读 PNG `tEXt` 块里的 workflow 文本（ComfyUI 写入的 keyword）。
fn png_workflow_text(bytes: &[u8]) -> Option<String> {
    if bytes.len() < 8 || &bytes[..8] != b"\x89PNG\r\n\x1a\n" {
        return None;
    }
    let mut offset = 8;
    while offset + 12 <= bytes.len() {
        let len = u32::from_be_bytes(bytes[offset..offset + 4].try_into().ok()?) as usize;
        let kind = &bytes[offset + 4..offset + 8];
        let data = bytes.get(offset + 8..offset + 8 + len)?;
        if kind == b"tEXt" {
            if let Some(sep) = data.iter().position(|&b| b == 0) {
                if &data[..sep] == b"workflow" {
                    return String::from_utf8(data[sep + 1..].to_vec()).ok();
                }
            }
        }
        offset += 12 + len;
    }
    None
}

/// 把 workflow 写入 WebP 的 EXIF `ImageDescription`（与 png2webp.py 的 piexif 写法一致）。
///
/// **不要**用第三方库的「写 WebP 元数据」实现：`little_exif 0.6.23` 把 EXIF 插在
/// `ALPH` 之后、`VP8` 之前（`pre_exif_chunks` 白名单漏了 `ALPH`，`vec.rs` / `file.rs` 各一份），
/// 带 alpha 的图会被 libwebp 判成非法容器、整张图解码失败（Pillow 报 `could not create decoder object`）。
/// 这里按规范自行组装：`VP8X → (ICCP) → (ALPH) → VP8/VP8L → EXIF`，并同步 RIFF 长度与 VP8X 标志位。
fn write_webp_workflow(path: &Path, workflow: &str) -> Result<(), AppError> {
    let bytes = std::fs::read(path)?;
    let mut chunks = parse_webp_chunks(&bytes)?;
    // 本函数只服务于「刚编码出来、尚无元数据」的文件；仍兜底去掉可能存在的旧 EXIF，避免出现两个
    chunks.retain(|(id, _)| id != b"EXIF");
    // 简单格式（无 alpha 的 VP8 / 无扩展的 VP8L）没有 VP8X：按规范补一个，画布尺寸从码流头取
    if !chunks.iter().any(|(id, _)| id == b"VP8X") {
        let canvas = chunks
            .iter()
            .find_map(|(id, data)| {
                if id == b"VP8 " {
                    vp8_canvas(data)
                } else if id == b"VP8L" {
                    vp8l_canvas(data)
                } else {
                    None
                }
            })
            .ok_or_else(|| {
                AppError::Message("写入 workflow 失败：无法解析 WebP 画布尺寸".into())
            })?;
        chunks.insert(0, (*b"VP8X", vp8x_payload(canvas)));
    }
    for (id, vp8x) in chunks.iter_mut() {
        if id == b"VP8X" {
            if let Some(flags) = vp8x.first_mut() {
                *flags |= 0x08; // EXIF 标志位
            }
            break;
        }
    }
    chunks.push((
        *b"EXIF",
        tiff_exif_image_description(&format!("Workflow:{workflow}")),
    ));
    std::fs::write(path, assemble_webp(&chunks))?;
    Ok(())
}

/// 解析 WebP 的 RIFF chunk 列表（保持原顺序），返回 `(fourcc, 载荷)`。
fn parse_webp_chunks(bytes: &[u8]) -> Result<Vec<([u8; 4], Vec<u8>)>, AppError> {
    if bytes.len() < 12 || &bytes[..4] != b"RIFF" || &bytes[8..12] != b"WEBP" {
        return Err(AppError::Message(
            "写入 workflow 失败：不是合法的 WebP 容器".into(),
        ));
    }
    let mut out = Vec::new();
    let mut off = 12;
    while off + 8 <= bytes.len() {
        let id: [u8; 4] = bytes[off..off + 4]
            .try_into()
            .expect("chunk id 固定 4 字节");
        let len = u32::from_le_bytes(
            bytes[off + 4..off + 8]
                .try_into()
                .expect("chunk 长度固定 4 字节"),
        ) as usize;
        let end = off + 8 + len;
        let data = bytes
            .get(off + 8..end)
            .ok_or_else(|| AppError::Message("写入 workflow 失败：WebP chunk 越界".into()))?;
        out.push((id, data.to_vec()));
        off = end + (len & 1); // RIFF 要求奇数长度补 1 字节
    }
    Ok(out)
}

/// 按 RIFF 规范拼回完整文件（chunk 顺序即传入顺序，长度奇数补 1 字节）。
fn assemble_webp(chunks: &[([u8; 4], Vec<u8>)]) -> Vec<u8> {
    let mut body = Vec::new();
    for (id, data) in chunks {
        body.extend_from_slice(id);
        body.extend_from_slice(&(data.len() as u32).to_le_bytes());
        body.extend_from_slice(data);
        if data.len() % 2 == 1 {
            body.push(0);
        }
    }
    let mut out = Vec::with_capacity(body.len() + 12);
    out.extend_from_slice(b"RIFF");
    out.extend_from_slice(&(body.len() as u32 + 4).to_le_bytes());
    out.extend_from_slice(b"WEBP");
    out.extend_from_slice(&body);
    out
}

/// VP8X 载荷：flags + 3 字节保留 + 画布宽高（各 3 字节，存「值 - 1」）
fn vp8x_payload((w, h): (u32, u32)) -> Vec<u8> {
    let mut data = vec![0u8, 0, 0, 0];
    data.extend_from_slice(&(w.saturating_sub(1)).to_le_bytes()[..3]);
    data.extend_from_slice(&(h.saturating_sub(1)).to_le_bytes()[..3]);
    data
}

/// VP8 关键帧头：3 字节帧标签 + `9d 01 2a` + 宽高各 14 bit（小端）
fn vp8_canvas(data: &[u8]) -> Option<(u32, u32)> {
    if data.len() < 10 || data[3..6] != [0x9d, 0x01, 0x2a] {
        return None;
    }
    let w = u16::from_le_bytes([data[6], data[7]]) & 0x3fff;
    let h = u16::from_le_bytes([data[8], data[9]]) & 0x3fff;
    Some((u32::from(w), u32::from(h)))
}

/// VP8L 头：1 字节签名 `2f` + 宽-1 / 高-1 各 14 bit（跨 4 字节，小端）
fn vp8l_canvas(data: &[u8]) -> Option<(u32, u32)> {
    if data.len() < 5 || data[0] != 0x2f {
        return None;
    }
    let bits = u32::from_le_bytes([data[1], data[2], data[3], data[4]]);
    Some(((bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1))
}

/// 只含一条 `ImageDescription`（0x010e）的最小 TIFF/EXIF。
/// WebP 的 EXIF chunk 直接存 TIFF 字节（**不带** JPEG APP1 的 `Exif\0\0` 前缀），与 piexif 产物同构；
/// TIFF 允许小端（`II*\0`），这里用小端。
fn tiff_exif_image_description(text: &str) -> Vec<u8> {
    let value = text.as_bytes();
    let ifd_offset = 8u32;
    // 头 8 + 条目数 2 + 一条 entry 12 + 下一个 IFD 偏移 4
    let value_offset = ifd_offset + 2 + 12 + 4;
    let mut out = Vec::with_capacity(value_offset as usize + value.len() + 1);
    out.extend_from_slice(b"II\x2a\x00");
    out.extend_from_slice(&ifd_offset.to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes()); // 一个 IFD entry
    out.extend_from_slice(&0x010eu16.to_le_bytes()); // ImageDescription
    out.extend_from_slice(&2u16.to_le_bytes()); // 类型 ASCII
    out.extend_from_slice(&((value.len() + 1) as u32).to_le_bytes()); // 含结尾 NUL
    out.extend_from_slice(&value_offset.to_le_bytes());
    out.extend_from_slice(&0u32.to_le_bytes()); // 没有下一个 IFD
    out.extend_from_slice(value);
    out.push(0);
    out
}

/// 替换的第一步（**短锁阶段**）：旧图必须存在，防止对无效 id 操作。
/// 命令层的编排把「导入新图」（重 IO）放在这一步之后、[`replace_commit`] 之前，期间不持锁。
pub(crate) fn replace_ensure_old(conn: &Connection, old_id: &str) -> Result<(), AppError> {
    if get_by_id(conn, old_id)?.is_none() {
        return Err(AppError::Message(format!("图像 {old_id} 不存在")));
    }
    Ok(())
}

/// 替换的最后一步（**短锁阶段**）：软删旧图，并把提示词/标签关联与元数据**复制**到新图。
/// 旧图保留原有全部信息（关联、标签、备注、收藏、安全），从回收站恢复后即可完整使用。
pub(crate) fn replace_commit(
    conn: &Connection,
    old_id: &str,
    new_img: &Image,
) -> std::result::Result<ImageReplaceOutcome, AppError> {
    let tx = conn.unchecked_transaction()?;
    // 软删旧图（进回收站可恢复）
    tx.execute(
        "UPDATE images SET is_deleted = 1, deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?1",
        rusqlite::params![old_id],
    )?;
    // 记录旧图 → 新图重定向：笔记里的旧占位符按此解析到当前图；
    // 旧图被彻底删除后 redirect 仍保留，解析不中断。
    tx.execute(
        "INSERT OR REPLACE INTO entity_redirects(from_kind, from_id, to_kind, to_id)
         VALUES ('image', ?1, 'image', ?2)",
        rusqlite::params![old_id, new_img.id],
    )?;
    // 复制提示词-图像关联到新图（旧图保留原关联，便于从回收站恢复后原信息完整）
    tx.execute(
        "INSERT OR IGNORE INTO prompt_image_relations(prompt_id, image_id)
         SELECT prompt_id, ?1 FROM prompt_image_relations WHERE image_id = ?2",
        rusqlite::params![new_img.id, old_id],
    )?;
    // 复制图像-标签关联到新图（旧图保留）
    tx.execute(
        "INSERT OR IGNORE INTO image_tag_relations(image_id, tag_id)
         SELECT ?1, tag_id FROM image_tag_relations WHERE image_id = ?2",
        rusqlite::params![new_img.id, old_id],
    )?;
    // 迁移元数据（备注/收藏/安全状态），保留用户手工设置
    tx.execute(
        "UPDATE images
         SET remark = (SELECT remark FROM images WHERE id = ?1),
             is_favorite = (SELECT is_favorite FROM images WHERE id = ?1),
             is_safe = (SELECT is_safe FROM images WHERE id = ?1)
         WHERE id = ?2",
        rusqlite::params![old_id, new_img.id],
    )?;
    // 更新新图与关联提示词的更新时间
    tx.execute(
        "UPDATE images SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?1",
        rusqlite::params![new_img.id],
    )?;
    let related_prompt_ids: Vec<String> = tx
        .prepare("SELECT prompt_id FROM prompt_image_relations WHERE image_id = ?1")?
        .query_map(rusqlite::params![new_img.id], |r| r.get(0))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    if !related_prompt_ids.is_empty() {
        let placeholders = vec!["?"; related_prompt_ids.len()].join(",");
        tx.execute(
            &format!(
                "UPDATE prompts SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
                 WHERE id IN ({placeholders})"
            ),
            rusqlite::params_from_iter(related_prompt_ids.iter()),
        )?;
    }
    tx.commit()?;

    let image = get_by_id(conn, &new_img.id)?
        .ok_or_else(|| AppError::Message("替换后读取图像失败".into()))?;
    Ok(ImageReplaceOutcome::Replaced {
        image,
        related_prompt_ids,
    })
}

/// 图像选择界面一次展示/打分的结果上限。
pub const PICKER_LIMIT: usize = 100;

/// 图像选择界面的相似度排序模式：用当前提示词 / 首图的 vec 与候选图像 vec 算余弦。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub enum PickerSortMode {
    Prompt,
    FirstImage,
}

#[derive(Debug, Serialize, Clone, specta::Type)]
pub struct PickerImage {
    pub image: ImageCard,
    pub similarity: f32,
}

#[derive(Debug, Serialize, Clone, specta::Type)]
pub struct PickerImages {
    pub items: Vec<PickerImage>,
    /// 被排除的「当前提示词已关联」数量
    pub excluded: usize,
    /// 候选中向量不可用（未建立或维度不一致）的数量
    pub vec_unavailable: usize,
}

#[derive(Debug, Serialize, Clone, specta::Type)]
pub struct PickerSortAvailability {
    pub prompt: bool,
    pub first_image: bool,
}

/// 相似度排序可用性：提示词 / 首图是否已有 vec。
pub fn picker_sort_availability(
    conn: &Connection,
    prompt_id: &str,
) -> std::result::Result<PickerSortAvailability, AppError> {
    let first_image = crate::domain::prompt_service::first_related_image_id(conn, prompt_id)?
        .map(|id| crate::domain::similarity_service::vec_of(conn, &id))
        .transpose()?
        .flatten();
    Ok(PickerSortAvailability {
        prompt: crate::domain::similarity_service::prompt_vec_of(conn, prompt_id)?.is_some(),
        first_image: first_image.is_some(),
    })
}

/// 候选图像里向量不可用的数量（未建立或维度不一致），已关联的图不计入。
fn picker_vec_unavailable(
    conn: &Connection,
    prompt_id: &str,
    dim: usize,
) -> rusqlite::Result<usize> {
    let count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM images
         WHERE is_deleted = 0
           AND id NOT IN (
             SELECT pir.image_id FROM prompt_image_relations pir
             JOIN images i ON i.id = pir.image_id AND i.is_deleted = 0
             WHERE pir.prompt_id = ?1
           )
           AND (vec IS NULL OR length(vec) <> ?2)",
        rusqlite::params![prompt_id, (dim * 4) as i64],
        |r| r.get(0),
    )?;
    Ok(count as usize)
}

/// 图像选择界面：按相似度排序**全部未删除图像**（与相似度结果页同一套全量打分），
/// 返回已排序的分数与 top100 卡片；启用后上层搜索/标签筛选被禁用，故不接受过滤参数。
pub fn list_picker_images_by_similarity(
    conn: &Connection,
    prompt_id: &str,
    mode: PickerSortMode,
) -> std::result::Result<PickerImages, AppError> {
    let related =
        crate::domain::prompt_service::related_image_ids_for_single_prompt(conn, prompt_id)?;
    let base = match mode {
        PickerSortMode::Prompt => {
            crate::domain::similarity_service::prompt_vec_of(conn, prompt_id)?
        }
        PickerSortMode::FirstImage => {
            match crate::domain::prompt_service::first_related_image_id(conn, prompt_id)? {
                Some(id) => crate::domain::similarity_service::vec_of(conn, &id)?,
                None => None,
            }
        }
    };
    let Some(base) = base else {
        return Ok(PickerImages {
            items: Vec::new(),
            excluded: related.len(),
            vec_unavailable: 0,
        });
    };
    let vec_unavailable = picker_vec_unavailable(conn, prompt_id, base.len())?;
    // 与结果页相同：全量候选 → 排除已关联 → 点积打分 → top100
    let mut candidates =
        crate::domain::similarity_service::image_rank_candidates(conn, base.len(), "")?;
    candidates.rows.retain(|(id, _)| !related.contains(id));
    // 相似度低于 0.5 不展示（与结果页阈值口径一致）
    let hits =
        crate::domain::similarity_service::score_ranked(&candidates.rows, &base, PICKER_LIMIT, 0.5);
    let ids: Vec<String> = hits.iter().map(|(id, _)| id.clone()).collect();
    let cards = cards_by_ids(conn, &ids)?;
    let score_by_id: HashMap<&str, f32> = hits
        .iter()
        .map(|(id, score)| (id.as_str(), *score))
        .collect();
    Ok(PickerImages {
        items: cards
            .into_iter()
            .map(|image| PickerImage {
                similarity: score_by_id.get(image.id.as_str()).copied().unwrap_or(0.0),
                image,
            })
            .collect(),
        excluded: related.len(),
        vec_unavailable,
    })
}

fn row_to_image(row: &rusqlite::Row) -> rusqlite::Result<Image> {
    Ok(Image {
        id: row.get(0)?,
        file_name: row.get(1)?,
        stored_name: row.get(2)?,
        relative_path: row.get(3)?,
        thumbnail_path: row.get(4)?,
        md5: row.get(5)?,
        width: row.get(6)?,
        height: row.get(7)?,
        file_size: row.get(8)?,
        gen_params: row.get(9)?,
        is_deleted: row.get::<_, i64>(10)? != 0,
        deleted_at: row.get(11)?,
        is_favorite: row.get::<_, i64>(12)? != 0,
        is_safe: row.get::<_, i64>(13)? != 0,
        created_at: row.get(14)?,
        updated_at: row.get(15)?,
        remark: row.get(16)?,
        has_vec: row.get(17)?,
    })
}

/// 计算文件 MD5（小写 32 位 hex）。
fn file_md5(path: &Path) -> rusqlite::Result<String> {
    use md5::{Digest, Md5};
    let bytes = std::fs::read(path).map_err(io_to_sql)?;
    let digest = Md5::digest(&bytes);
    Ok(digest
        .iter()
        .map(|b| format!("{:02x}", b))
        .collect::<String>())
}

fn io_to_sql(e: std::io::Error) -> rusqlite::Error {
    rusqlite::Error::ToSqlConversionFailure(Box::new(e))
}

/// Unix 秒 → 6 位年月字符串（YYYYMM），使用 Howard Hinnant 的民用日期换算。
fn unix_to_yyyymm(secs: i64) -> String {
    let days = secs.div_euclid(86_400);
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let m = mp + if mp < 10 { 3 } else { -9 };
    let year = if m <= 2 { y + 1 } else { y };
    format!("{:04}{:02}", year, m)
}

/// 将一批图片关联到提示词，并把本次**新增关联**的图像安全评级同步为提示词的安全评级。
/// 新关联按传入顺序追加到 sort_order 末尾；已存在的关联不改写安全评级与排序。
pub fn relate_images_to_prompt_with_safe(
    conn: &Connection,
    prompt_id: &str,
    image_ids: &[String],
) -> std::result::Result<usize, AppError> {
    let is_safe: i64 = conn
        .query_row(
            "SELECT is_safe FROM prompts WHERE id = ?1 AND is_deleted = 0",
            rusqlite::params![prompt_id],
            |r| r.get(0),
        )
        .optional()?
        .ok_or_else(|| AppError::Message("提示词不存在或已删除".into()))?;

    let tx = conn.unchecked_transaction()?;
    let mut next_order: i64 = tx.query_row(
        "SELECT COALESCE(MAX(sort_order) + 1, 0)
         FROM prompt_image_relations
         WHERE prompt_id = ?1",
        rusqlite::params![prompt_id],
        |r| r.get(0),
    )?;
    let mut count = 0usize;
    for image_id in image_ids {
        let inserted = tx.execute(
            "INSERT OR IGNORE INTO prompt_image_relations(prompt_id, image_id, sort_order)
             VALUES (?1, ?2, ?3)",
            rusqlite::params![prompt_id, image_id, next_order],
        )?;
        if inserted > 0 {
            tx.execute(
                "UPDATE images SET is_safe = ?1,
                    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
                 WHERE id = ?2",
                rusqlite::params![is_safe, image_id],
            )?;
            tx.execute(
                "UPDATE prompts SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?1",
                rusqlite::params![prompt_id],
            )?;
            count += inserted;
            next_order += 1;
        }
    }
    tx.commit()?;
    Ok(count)
}

/// 将图片关联到已存在的提示词（幂等），返回实际新增的关联数；供新建提示词选择图像时使用。
/// 关联视为双向内容变更，同步提示词与图像两侧的 updated_at。
pub fn relate_image_to_prompt(
    conn: &Connection,
    prompt_id: &str,
    image_id: &str,
) -> rusqlite::Result<usize> {
    let tx = conn.unchecked_transaction()?;
    let inserted = tx.execute(
        "INSERT OR IGNORE INTO prompt_image_relations(prompt_id, image_id) VALUES (?1, ?2)",
        rusqlite::params![prompt_id, image_id],
    )?;
    if inserted > 0 {
        tx.execute(
            "UPDATE prompts SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?1",
            rusqlite::params![prompt_id],
        )?;
        tx.execute(
            "UPDATE images SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?1",
            rusqlite::params![image_id],
        )?;
    }
    tx.commit()?;
    Ok(inserted)
}

/// 返回单张图像关联的提示词列表（含标题/内容/翻译/备注/标签），供详情页左侧展示。
/// 标签走一次批量查询后按 prompt_id 分组回填，避免每条提示词各查一次的 N+1。
pub fn list_related_prompts(conn: &Connection, image_id: &str) -> Result<Vec<LinkedPrompt>> {
    let mut stmt = conn.prepare(
        "SELECT pr.id, pr.title, pr.content, pr.content_translate, pr.remark, pr.is_favorite, pr.is_safe, pr.vec IS NOT NULL
         FROM prompt_image_relations pir
         JOIN prompts pr ON pr.id = pir.prompt_id
         WHERE pir.image_id = ?1 AND pr.is_deleted = 0
         ORDER BY pr.created_at",
    )?;
    let rows = stmt.query_map(rusqlite::params![image_id], |r| {
        Ok(LinkedPrompt {
            id: r.get(0)?,
            title: r.get(1)?,
            content: r.get(2)?,
            content_translate: r.get(3)?,
            remark: r.get(4)?,
            is_favorite: r.get(5)?,
            is_safe: r.get(6)?,
            has_vec: r.get(7)?,
            tags: Vec::new(),
        })
    })?;
    let mut list: Vec<LinkedPrompt> = rows.collect::<Result<_>>()?;
    let ids: Vec<&str> = list.iter().map(|p| p.id.as_str()).collect();
    let mut tags = tags_by_owner(conn, TagDomain::Prompt, &ids)?;
    for p in list.iter_mut() {
        p.tags = tags.remove(&p.id).unwrap_or_default();
    }
    Ok(list)
}

/// 回收站图像卡片正文：{imageId: 首条关联提示词内容}。
/// 「首条」口径与主页 `get_image_prompts_map` 后取 `[0]` 一致（按提示词 created_at 最早）；
/// 差异是**不过滤提示词删除态**——回收站特殊语义：只要关联关系还在，
/// 即使关联提示词本身也在提示词回收站里，正文仍然显示。
pub fn first_prompts_for_trashed(
    conn: &Connection,
    ids: &[String],
) -> Result<HashMap<String, String>> {
    if ids.is_empty() {
        return Ok(HashMap::new());
    }
    let placeholders = vec!["?"; ids.len()].join(",");
    let sql = format!(
        "SELECT image_id, content
         FROM (
            SELECT pir.image_id AS image_id, pr.content AS content,
                   ROW_NUMBER() OVER (PARTITION BY pir.image_id ORDER BY pr.created_at, pir.rowid) AS rn
            FROM prompt_image_relations pir
            JOIN prompts pr ON pr.id = pir.prompt_id
            WHERE pir.image_id IN ({placeholders})
         )
         WHERE rn = 1"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(rusqlite::params_from_iter(ids.iter()), |r| {
        Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
    })?;
    let mut map: HashMap<String, String> = HashMap::new();
    for row in rows {
        let (image_id, content) = row?;
        map.insert(image_id, content);
    }
    Ok(map)
}

/// 图像缩略图映射：{imageId: 相对路径}，只取**未删除**且已有 `thumbnail_path` 的条目。
/// 返回 `images.thumbnail_path` 原值（相对数据目录），由前端拼 asset URL。
/// 与提示词侧 `prompt_service::thumbs_for`（取关联首图）对称：两侧都服务「只有 id、没有实体行」的场景。
pub fn thumbs_for(conn: &Connection, ids: &[String]) -> Result<HashMap<String, String>> {
    if ids.is_empty() {
        return Ok(HashMap::new());
    }
    let placeholders = vec!["?"; ids.len()].join(",");
    let sql = format!(
        "SELECT id, thumbnail_path FROM images
         WHERE is_deleted = 0 AND thumbnail_path IS NOT NULL AND id IN ({placeholders})"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(rusqlite::params_from_iter(ids.iter()), |r| {
        Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
    })?;
    let mut map: HashMap<String, String> = HashMap::new();
    for row in rows {
        let (id, thumb_rel) = row?;
        map.insert(id, thumb_rel);
    }
    Ok(map)
}

#[cfg(test)]
#[path = "image_service.test.rs"]
mod tests;
