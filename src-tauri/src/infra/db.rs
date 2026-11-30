//! 数据库连接管理与 schema 初始化。
//! 持久化细节集中在基础设施层，业务层通过 repository 接口访问。

use crate::infra::error::AppError;
use rusqlite::{Connection, OptionalExtension};
use std::future::Future;
use std::panic::Location;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, TryLockError};
use std::time::{Duration, Instant};
use tauri::State;

/// 锁等待 / 持锁超过该阈值即记 WARN（落 `paim.log`；release 的默认级别也是 WARN，
/// 因此线上「某个功能卡住」能直接留下证据——这正是「保存卡住却一条日志都没有」那次事故缺失的东西）。
const LOCK_WARN: Duration = Duration::from_millis(500);

/// 单元测试里不写锁告警：测试常常整段落持锁（一整段测试就是一个「长持锁」），
/// 写进 `paim.log` 只会稀释真信号。e2e 与真实运行走应用二进制，不受此影响。
#[cfg(test)]
const LOCK_LOGGING: bool = false;
#[cfg(not(test))]
const LOCK_LOGGING: bool = true;

/// 连接锁等待上限（有界策略）：正常命令 ms 级完成，等超过该值即视为「上游被长期占用」，
/// 直接报错而不是把命令永久挂住（卡死 → 报错，且文案点名持锁者，见 [`DbConn::lock_wait`]）。
/// 只有备份导入 / 导出这类设计上整段独占的任务走 [`DbConn::lock_unbounded`]，不受此限。
const LOCK_TIMEOUT: Duration = Duration::from_secs(10);

/// 取锁等待策略：**区分来源**——默认有界，白名单无界。
#[derive(Clone, Copy)]
enum WaitPolicy {
    /// 默认：等待超过 [`LOCK_TIMEOUT`] 即报错退出（所有 `db::blocking` 走这条）。
    Bounded,
    /// 白名单（备份导入 / 导出）：整段任务独占，等待无上限。
    Unbounded,
}

/// 当前持锁者的调用点（诊断用）：取锁时写入、guard drop 时清除；
/// 等待超阈值时打进日志，一眼看出「谁在等、谁占着锁、占了多久」。
struct Holder {
    id: u64,
    at: &'static Location<'static>,
    since: Instant,
}

static HOLDER: Mutex<Option<Holder>> = Mutex::new(None);
static NEXT_GUARD_ID: AtomicU64 = AtomicU64::new(1);

/// 应用持有的数据库连接（单连接 + Mutex），通过 Tauri managed state 注入。
/// Arc 包装使查询命令能克隆句柄丢进 `spawn_blocking`（见 commands::db_blocking）。
pub struct BkDb(pub Arc<DbConn>);

/// 单连接锁：取锁统一走 [`DbConn::lock`]，带等待 / 持锁时长计量。
pub struct DbConn(Mutex<Connection>);

/// 连接锁 guard：`Deref` 到 `Connection`；drop 时**先释放锁**再统计持锁时长
/// （日志是文件 IO，算进持锁时长会把标尺自己搞歪）。
pub struct DbGuard<'a> {
    inner: Option<MutexGuard<'a, Connection>>,
    id: u64,
    at: &'static Location<'static>,
    since: Instant,
}

impl DbConn {
    pub fn new(conn: Connection) -> Self {
        Self(Mutex::new(conn))
    }

    /// 取得连接锁（**默认有界**：等待超过 [`LOCK_TIMEOUT`] 直接报错，不把命令永久挂住）。
    /// 等待或持锁超过 [`LOCK_WARN`] 记 WARN，日志带各自的调用点
    /// （`文件:行` 就是出问题的命令，省掉为每个调用点手写名字）。
    ///
    /// 新代码一律用它；只有备份导入 / 导出这类**设计上整段独占**的长任务才用
    /// [`DbConn::lock_unbounded`]——从而「只允许合理的操作长时间占用 db 锁」。
    #[track_caller]
    pub fn lock(&self) -> Result<DbGuard<'_>, AppError> {
        self.lock_wait(Location::caller(), WaitPolicy::Bounded, LOCK_TIMEOUT)
    }

    /// 白名单取锁：备份导入 / 导出等整段独占任务，等待**无上限**（不会被超时打断）。
    #[track_caller]
    pub fn lock_unbounded(&self) -> Result<DbGuard<'_>, AppError> {
        self.lock_wait(Location::caller(), WaitPolicy::Unbounded, LOCK_TIMEOUT)
    }

    /// 取锁主实现。先 `try_lock` 并在 [`LOCK_WARN`] 内短睡重试：μs 级微竞争根本不值得写日志
    /// （日志是文件 IO，同步命令里等于再占一次主线程）；等够阈值先留一次「谁在等 + 谁占着锁」，
    /// 之后按 `policy` 分叉——有界到 `timeout` 报错退出，无界转入阻塞等待。
    ///
    /// `timeout` 作为入参而非直接读常量，便于单测用极短超时验证（不必真等 10s）。
    fn lock_wait(
        &self,
        at: &'static Location<'static>,
        policy: WaitPolicy,
        timeout: Duration,
    ) -> Result<DbGuard<'_>, AppError> {
        let start = Instant::now();
        let mut warned = false;
        let inner = loop {
            match self.0.try_lock() {
                Ok(guard) => break guard,
                // 与改造前一致：中毒直接当错误返回（不做 into_inner 恢复）
                Err(TryLockError::Poisoned(e)) => return Err(AppError::Message(e.to_string())),
                Err(TryLockError::WouldBlock) => {
                    let waited = start.elapsed();
                    // 有界：到点即报错退出——把「卡死」变成可读的失败，并在文案里点名持锁者
                    if matches!(policy, WaitPolicy::Bounded) && waited >= timeout {
                        let holder = holder_desc();
                        if LOCK_LOGGING {
                            crate::log_warn!(
                                "db 锁等待超时 {}ms {} —— {holder}",
                                waited.as_millis(),
                                at_desc(at)
                            );
                        }
                        return Err(AppError::Message(format!(
                            "数据库繁忙：等待连接锁超过 {}ms（当前持有 {holder}），请稍后重试",
                            timeout.as_millis()
                        )));
                    }
                    if waited < LOCK_WARN {
                        std::thread::sleep(Duration::from_millis(2));
                        continue;
                    }
                    // 等够阈值：卡住期间（而不是事后）就留下「谁在等 + 谁占着锁 + 占了多久」
                    if !warned && LOCK_LOGGING {
                        warned = true;
                        crate::log_warn!("db 锁等待中 {} —— {}", at_desc(at), holder_desc());
                    }
                    match policy {
                        WaitPolicy::Unbounded => {
                            let guard = self
                                .0
                                .lock()
                                .map_err(|e| AppError::Message(e.to_string()))?;
                            if LOCK_LOGGING {
                                crate::log_warn!(
                                    "db 锁等待 {}ms 后取得 {}",
                                    start.elapsed().as_millis(),
                                    at_desc(at)
                                );
                            }
                            break guard;
                        }
                        WaitPolicy::Bounded => {
                            // 退避轮询：既不空转烧 CPU，也保证锁一释放就尽快拿到
                            let ms = waited.as_millis();
                            let backoff: u64 = if ms < 100 {
                                5
                            } else if ms < 1000 {
                                20
                            } else {
                                50
                            };
                            std::thread::sleep(Duration::from_millis(backoff));
                            continue;
                        }
                    }
                }
            }
        };
        let id = NEXT_GUARD_ID.fetch_add(1, Ordering::Relaxed);
        let since = Instant::now();
        if let Ok(mut slot) = HOLDER.lock() {
            *slot = Some(Holder { id, at, since });
        }
        Ok(DbGuard {
            inner: Some(inner),
            id,
            at,
            since,
        })
    }
}

impl std::ops::Deref for DbGuard<'_> {
    type Target = Connection;

    fn deref(&self) -> &Connection {
        self.inner.as_ref().expect("db guard 只在 drop 中短暂为空")
    }
}

impl std::ops::DerefMut for DbGuard<'_> {
    fn deref_mut(&mut self) -> &mut Connection {
        self.inner.as_mut().expect("db guard 只在 drop 中短暂为空")
    }
}

impl Drop for DbGuard<'_> {
    fn drop(&mut self) {
        // 先放锁：日志是文件 IO，不能算进持锁时长
        drop(self.inner.take());
        if let Ok(mut slot) = HOLDER.lock() {
            if slot.as_ref().is_some_and(|cur| cur.id == self.id) {
                *slot = None;
            }
        }
        let held = self.since.elapsed();
        if LOCK_LOGGING && held >= LOCK_WARN {
            crate::log_warn!("db 锁持有 {}ms（{}）", held.as_millis(), at_desc(self.at));
        }
    }
}

/// 调用点文本：`文件名:行`（完整路径会淹掉日志）。
fn at_desc(at: &'static Location<'static>) -> String {
    let file = at
        .file()
        .rsplit(|c| c == '/' || c == '\\')
        .next()
        .unwrap_or(at.file());
    format!("{file}:{}", at.line())
}

/// 当前持锁者描述（无人在持锁时给出「可能刚释放」的提示，避免误判）。
fn holder_desc() -> String {
    let Ok(slot) = HOLDER.lock() else {
        return "当前持锁者未知".to_string();
    };
    match slot.as_ref() {
        Some(h) => format!(
            "当前持有 {} 已 {}ms",
            at_desc(h.at),
            h.since.elapsed().as_millis()
        ),
        None => "当前无人持锁（可能刚释放）".to_string(),
    }
}

/// 访问数据库的唯一入口：把「等连接锁 + 执行闭包」丢进**专用阻塞线程池**。
/// 命令层与 infra 自身的命令都用它，避免两份实现。
///
/// 为什么必须有这一层（见 docs/lessons.md 第 12 / 28 节）：
/// - 不带 `async` 的 Tauri 命令在宿主**主线程内联执行**，慢 SQL / 等锁会冻结窗口消息循环；
/// - `#[tauri::command(async)]` 也不是答案——宏给同步函数体生成的代码只是把它放进
///   `async_runtime::spawn` 的 async 任务里，阻塞操作会占住 **async 工作线程**（默认按核数），
///   几条慢命令就能把整个异步运行时拖住；真正该用的是独立阻塞池 `spawn_blocking`。
///
/// 取锁走**有界**策略（见 [`DbConn::lock_wait`]，等待超 [`LOCK_TIMEOUT`] 报错而非永久挂住），
/// 带等待/持锁计量，调用点用 `#[track_caller]` 自动取到，
/// 所以形态是「非 async 函数返回 future」而不是 `async fn`
/// （`#[track_caller]` 在 async fn 上是 no-op，rust-lang/rust#110011）。
#[track_caller]
pub fn blocking<T, F>(
    db: &State<'_, BkDb>,
    f: F,
) -> impl Future<Output = Result<T, AppError>> + Send + 'static
where
    F: FnOnce(&Connection) -> Result<T, AppError> + Send + 'static,
    T: Send + 'static,
{
    let at = Location::caller();
    let db = Arc::clone(&db.0);
    async move {
        tauri::async_runtime::spawn_blocking(move || {
            let conn = db.lock_wait(at, WaitPolicy::Bounded, LOCK_TIMEOUT)?;
            f(&conn)
        })
        .await
        .map_err(|e| AppError::Message(format!("数据库任务执行失败: {e}")))?
    }
}

/// 打开（必要时创建）数据库并执行 DDL。
/// 表名与字段名与 prompt-manager 完全一致，便于后续数据导入；
/// 时间列沿用本项目的 ISO 8601 UTC 约定（详见项目记忆文档）。
pub fn init(path: PathBuf) -> rusqlite::Result<BkDb> {
    Ok(BkDb(Arc::new(DbConn::new(open_connection(path)?))))
}

fn migration_error(message: impl Into<String>) -> rusqlite::Error {
    rusqlite::Error::SqliteFailure(
        rusqlite::ffi::Error::new(rusqlite::ffi::SQLITE_ERROR),
        Some(message.into()),
    )
}

fn table_exists(conn: &Connection, table: &str) -> rusqlite::Result<bool> {
    Ok(conn
        .query_row(
            "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?1",
            [table],
            |_| Ok(()),
        )
        .optional()?
        .is_some())
}

fn column_exists(conn: &Connection, table: &str, column: &str) -> rusqlite::Result<bool> {
    if !table_exists(conn, table)? {
        return Ok(false);
    }
    let mut stmt = conn.prepare(&format!("PRAGMA table_info({table})"))?;
    let exists = stmt
        .query_map([], |row| row.get::<_, String>(1))?
        .filter_map(Result::ok)
        .any(|name| name == column);
    Ok(exists)
}

fn rename_table_if_needed(conn: &Connection, legacy: &str, current: &str) -> rusqlite::Result<()> {
    let legacy_exists = table_exists(conn, legacy)?;
    let current_exists = table_exists(conn, current)?;
    match (legacy_exists, current_exists) {
        (true, true) => Err(migration_error(format!(
            "数据库迁移冲突：{legacy} 与 {current} 同时存在，已中止以避免数据丢失"
        ))),
        (true, false) => {
            conn.execute_batch(&format!("ALTER TABLE {legacy} RENAME TO {current}"))?;
            Ok(())
        }
        _ => Ok(()),
    }
}

fn ensure_renamed_column(
    conn: &Connection,
    table: &str,
    legacy: &str,
    current: &str,
    decl: &str,
) -> rusqlite::Result<()> {
    if !table_exists(conn, table)? || column_exists(conn, table, current)? {
        return Ok(());
    }
    if column_exists(conn, table, legacy)? {
        conn.execute_batch(&format!(
            "ALTER TABLE {table} RENAME COLUMN {legacy} TO {current}"
        ))?;
    } else {
        conn.execute_batch(&format!("ALTER TABLE {table} ADD COLUMN {current} {decl}"))?;
    }
    Ok(())
}

/// 迁移 v5 及更早的持久化命名。旧名只允许出现在这里，产品代码不再使用。
fn migrate_legacy_names(conn: &Connection) -> rusqlite::Result<()> {
    rename_table_if_needed(conn, "memos", "notes")?;
    rename_table_if_needed(conn, "memo_image_relations", "note_image_relations")?;
    rename_table_if_needed(conn, "memo_prompt_relations", "note_prompt_relations")?;

    ensure_renamed_column(conn, "note_image_relations", "memo_id", "note_id", "TEXT")?;
    ensure_renamed_column(conn, "note_prompt_relations", "memo_id", "note_id", "TEXT")?;

    conn.execute_batch(
        "DROP INDEX IF EXISTS idx_memos_active_updated;
         DROP INDEX IF EXISTS idx_memos_created_at;
         DROP INDEX IF EXISTS idx_memos_is_deleted;
         DROP INDEX IF EXISTS idx_memos_active_favorite;
         DROP INDEX IF EXISTS idx_memos_active_title;
         DROP INDEX IF EXISTS idx_memo_image_relations_memo_sort;
         DROP INDEX IF EXISTS idx_memo_image_relations_image_id;
         DROP INDEX IF EXISTS idx_memo_prompt_relations_memo_sort;
         DROP INDEX IF EXISTS idx_memo_prompt_relations_prompt_id;",
    )?;

    if !table_exists(conn, "notes")? {
        return Ok(());
    }
    let legacy_ids: i64 = conn.query_row(
        "SELECT COUNT(*) FROM notes WHERE id LIKE 'memo_%'",
        [],
        |row| row.get(0),
    )?;
    if legacy_ids == 0 {
        return Ok(());
    }

    conn.execute_batch("PRAGMA foreign_keys = OFF;")?;
    let rewritten = conn.execute_batch(
        "BEGIN IMMEDIATE;
         UPDATE notes SET id = 'note_' || substr(id, 6) WHERE id LIKE 'memo_%';
         UPDATE note_image_relations SET note_id = 'note_' || substr(note_id, 6)
           WHERE note_id LIKE 'memo_%';
         UPDATE note_prompt_relations SET note_id = 'note_' || substr(note_id, 6)
           WHERE note_id LIKE 'memo_%';
         COMMIT;",
    );
    if rewritten.is_err() {
        let _ = conn.execute_batch("ROLLBACK;");
    }
    conn.execute_batch("PRAGMA foreign_keys = ON;")?;
    rewritten?;

    let mut check = conn.prepare("PRAGMA foreign_key_check")?;
    let violations = check.query_map([], |_| Ok(()))?.count();
    if violations > 0 {
        return Err(migration_error(format!(
            "数据库迁移后外键校验失败：{violations} 条"
        )));
    }
    Ok(())
}

/// 打开（必要时创建）数据库并执行 DDL，返回裸连接。
/// 供 init 包装与备份导入「换连接」场景（backup_common::open_app_db）。
pub fn open_connection(path: PathBuf) -> rusqlite::Result<Connection> {
    let conn = Connection::open(&path)?;
    // 自定义 SQL 函数必须在建连时注册（备份导入换连接也走这里）
    super::regexp::register(&conn)?;
    conn.execute_batch(
        r#"
        PRAGMA journal_mode = WAL;
        PRAGMA foreign_keys = ON;
        "#,
    )?;
    migrate_legacy_names(&conn)?;
    conn.execute_batch(
        r#"
        -- 提示词表
        CREATE TABLE IF NOT EXISTS prompts (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            content TEXT NOT NULL,
            content_translate TEXT DEFAULT '',
            created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
            updated_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
            is_deleted INTEGER DEFAULT 0,
            deleted_at TEXT,
            is_favorite INTEGER DEFAULT 0,
            is_safe INTEGER DEFAULT 1,
            remark TEXT DEFAULT '',
            -- 语义向量（相似度检索）：f32 LE BLOB，写入前已 L2 归一化；老库由 ensure_column 补列
            vec BLOB
        );

        -- 图像表
        CREATE TABLE IF NOT EXISTS images (
            id TEXT PRIMARY KEY,
            file_name TEXT NOT NULL,
            stored_name TEXT NOT NULL,
            relative_path TEXT NOT NULL,
            thumbnail_path TEXT,
            md5 TEXT UNIQUE,
            width INTEGER,
            height INTEGER,
            file_size INTEGER DEFAULT 0,
            gen_params TEXT DEFAULT '{}',
            is_deleted INTEGER DEFAULT 0,
            deleted_at TEXT,
            is_favorite INTEGER DEFAULT 0,
            is_safe INTEGER DEFAULT 1,
            created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
            updated_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
            remark TEXT DEFAULT '',
            -- 语义向量（相似度检索）：f32 LE BLOB，写入前已 L2 归一化；老库由 ensure_column 补列
            vec BLOB
        );

        -- 提示词标签组表
        CREATE TABLE IF NOT EXISTS prompt_tag_groups (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL UNIQUE,
            sort_order INTEGER DEFAULT 0,
            created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
            updated_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
        );

        -- 提示词标签表
        CREATE TABLE IF NOT EXISTS prompt_tags (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT UNIQUE NOT NULL,
            group_id INTEGER,
            created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
            updated_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
            FOREIGN KEY (group_id) REFERENCES prompt_tag_groups(id) ON DELETE SET NULL
        );

        -- 提示词-标签关联表
        CREATE TABLE IF NOT EXISTS prompt_tag_relations (
            prompt_id TEXT,
            tag_id INTEGER,
            PRIMARY KEY (prompt_id, tag_id),
            FOREIGN KEY (prompt_id) REFERENCES prompts(id) ON DELETE CASCADE,
            FOREIGN KEY (tag_id) REFERENCES prompt_tags(id) ON DELETE CASCADE
        );

        -- 提示词-图像关联表
        CREATE TABLE IF NOT EXISTS prompt_image_relations (
            prompt_id TEXT,
            image_id TEXT,
            sort_order INTEGER DEFAULT 0,
            PRIMARY KEY (prompt_id, image_id),
            FOREIGN KEY (prompt_id) REFERENCES prompts(id) ON DELETE CASCADE,
            FOREIGN KEY (image_id) REFERENCES images(id) ON DELETE CASCADE
        );

        -- 笔记表：正文是 Markdown 源；plain_text 是派生纯文本（搜索 / 列表摘要用）
        CREATE TABLE IF NOT EXISTS notes (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL DEFAULT '',
            content_md TEXT NOT NULL DEFAULT '',
            plain_text TEXT NOT NULL DEFAULT '',
            created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
            updated_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
            is_deleted INTEGER DEFAULT 0,
            deleted_at TEXT,
            is_favorite INTEGER DEFAULT 0,
            edit_view TEXT NOT NULL DEFAULT 'split'
        );

        -- 笔记-图像引用：保存时从 Markdown 占位符派生，sort_order 按首次出现顺序
        CREATE TABLE IF NOT EXISTS note_image_relations (
            note_id TEXT,
            image_id TEXT,
            sort_order INTEGER DEFAULT 0,
            PRIMARY KEY (note_id, image_id),
            FOREIGN KEY (note_id) REFERENCES notes(id) ON DELETE CASCADE,
            FOREIGN KEY (image_id) REFERENCES images(id) ON DELETE CASCADE
        );

        -- 笔记-提示词引用（与图像侧对称）
        CREATE TABLE IF NOT EXISTS note_prompt_relations (
            note_id TEXT,
            prompt_id TEXT,
            sort_order INTEGER DEFAULT 0,
            PRIMARY KEY (note_id, prompt_id),
            FOREIGN KEY (note_id) REFERENCES notes(id) ON DELETE CASCADE,
            FOREIGN KEY (prompt_id) REFERENCES prompts(id) ON DELETE CASCADE
        );

        -- 实体重定向：图像替换 / 提示词合并后「旧 id → 新 id」的软引用解析。
        -- 不加外键：旧记录被彻底删除后，笔记里的旧占位符仍要能解析到新实体。
        CREATE TABLE IF NOT EXISTS entity_redirects (
            from_kind TEXT NOT NULL,
            from_id TEXT NOT NULL,
            to_kind TEXT NOT NULL,
            to_id TEXT NOT NULL,
            created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
            PRIMARY KEY (from_kind, from_id)
        );

        -- 图像标签组表
        CREATE TABLE IF NOT EXISTS image_tag_groups (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL UNIQUE,
            sort_order INTEGER DEFAULT 0,
            created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
            updated_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
        );

        -- 图像标签表
        CREATE TABLE IF NOT EXISTS image_tags (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT UNIQUE NOT NULL,
            group_id INTEGER,
            created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
            updated_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
            FOREIGN KEY (group_id) REFERENCES image_tag_groups(id) ON DELETE SET NULL
        );

        -- 图像-标签关联表
        CREATE TABLE IF NOT EXISTS image_tag_relations (
            image_id TEXT,
            tag_id INTEGER,
            PRIMARY KEY (image_id, tag_id),
            FOREIGN KEY (image_id) REFERENCES images(id) ON DELETE CASCADE,
            FOREIGN KEY (tag_id) REFERENCES image_tags(id) ON DELETE CASCADE
        );

        -- 标签回收站：删除标签时写入标签名 / 组 / 关联实体 id 快照，恢复时重建标签与关联
        CREATE TABLE IF NOT EXISTS prompt_tag_trash (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            tag_name TEXT NOT NULL,
            group_id INTEGER,
            owner_ids TEXT NOT NULL,
            owner_count INTEGER NOT NULL,
            deleted_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
        );
        CREATE TABLE IF NOT EXISTS image_tag_trash (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            tag_name TEXT NOT NULL,
            group_id INTEGER,
            owner_ids TEXT NOT NULL,
            owner_count INTEGER NOT NULL,
            deleted_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
        );

        -- 数据库版本表
        CREATE TABLE IF NOT EXISTS db_version (
            version INTEGER PRIMARY KEY,
            applied_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
        );

        -- 索引定义与 prompt-manager 保持一致,保证导入 pm 数据后查询性能对齐
        CREATE INDEX IF NOT EXISTS idx_prompts_updated_at ON prompts(updated_at DESC);
        CREATE INDEX IF NOT EXISTS idx_prompts_created_at ON prompts(created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_prompts_is_deleted ON prompts(is_deleted);
        CREATE INDEX IF NOT EXISTS idx_prompts_is_favorite ON prompts(is_favorite);
        CREATE INDEX IF NOT EXISTS idx_prompts_is_safe ON prompts(is_safe);
        CREATE INDEX IF NOT EXISTS idx_prompts_deleted_updated ON prompts(is_deleted, updated_at DESC);
        CREATE INDEX IF NOT EXISTS idx_prompts_title_deleted ON prompts(title, is_deleted);
        CREATE INDEX IF NOT EXISTS idx_images_updated_at ON images(updated_at DESC);
        CREATE INDEX IF NOT EXISTS idx_images_created_at ON images(created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_images_is_deleted ON images(is_deleted);
        CREATE INDEX IF NOT EXISTS idx_images_is_favorite ON images(is_favorite);
        CREATE INDEX IF NOT EXISTS idx_images_is_safe ON images(is_safe);
        CREATE INDEX IF NOT EXISTS idx_images_md5 ON images(md5);
        CREATE INDEX IF NOT EXISTS idx_images_deleted_updated ON images(is_deleted, updated_at DESC);
        CREATE INDEX IF NOT EXISTS idx_prompt_image_relations_prompt_sort ON prompt_image_relations(prompt_id, sort_order ASC);
        CREATE INDEX IF NOT EXISTS idx_prompt_image_relations_image_id ON prompt_image_relations(image_id);
        CREATE INDEX IF NOT EXISTS idx_notes_active_updated ON notes(updated_at DESC) WHERE is_deleted = 0;
        CREATE INDEX IF NOT EXISTS idx_notes_created_at ON notes(created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_notes_is_deleted ON notes(is_deleted);
        CREATE INDEX IF NOT EXISTS idx_notes_active_favorite ON notes(updated_at DESC) WHERE is_deleted = 0 AND is_favorite = 1;
        CREATE INDEX IF NOT EXISTS idx_notes_active_title ON notes(title) WHERE is_deleted = 0;
        CREATE INDEX IF NOT EXISTS idx_note_image_relations_note_sort ON note_image_relations(note_id, sort_order ASC);
        CREATE INDEX IF NOT EXISTS idx_note_image_relations_image_id ON note_image_relations(image_id);
        CREATE INDEX IF NOT EXISTS idx_note_prompt_relations_note_sort ON note_prompt_relations(note_id, sort_order ASC);
        CREATE INDEX IF NOT EXISTS idx_note_prompt_relations_prompt_id ON note_prompt_relations(prompt_id);
        CREATE INDEX IF NOT EXISTS idx_entity_redirects_to ON entity_redirects(to_kind, to_id);
        CREATE INDEX IF NOT EXISTS idx_prompt_tag_relations_tag_id ON prompt_tag_relations(tag_id);
        CREATE INDEX IF NOT EXISTS idx_image_tag_relations_image_id ON image_tag_relations(image_id);
        CREATE INDEX IF NOT EXISTS idx_image_tag_relations_tag_id ON image_tag_relations(tag_id);
        CREATE INDEX IF NOT EXISTS idx_prompt_tags_group_id ON prompt_tags(group_id);
        CREATE INDEX IF NOT EXISTS idx_image_tags_group_id ON image_tags(group_id);
        CREATE INDEX IF NOT EXISTS idx_prompts_active_updated ON prompts(updated_at DESC) WHERE is_deleted = 0;
        CREATE INDEX IF NOT EXISTS idx_images_active_updated ON images(updated_at DESC) WHERE is_deleted = 0;
        CREATE INDEX IF NOT EXISTS idx_prompts_active_favorite ON prompts(updated_at DESC) WHERE is_deleted = 0 AND is_favorite = 1;
        CREATE INDEX IF NOT EXISTS idx_images_active_favorite ON images(updated_at DESC) WHERE is_deleted = 0 AND is_favorite = 1;
        -- 主页排序键（分页后 ORDER BY 走 SQL，万级数据不能 filesort）
        CREATE INDEX IF NOT EXISTS idx_images_active_file_size ON images(file_size) WHERE is_deleted = 0;
        -- 文件名排序已改 file_name（显示名口径），旧 stored_name 索引随迁移删除
DROP INDEX IF EXISTS idx_images_active_stored_name;
CREATE INDEX IF NOT EXISTS idx_images_active_file_name ON images(file_name) WHERE is_deleted = 0;
        CREATE INDEX IF NOT EXISTS idx_images_active_width ON images(width) WHERE is_deleted = 0;
        CREATE INDEX IF NOT EXISTS idx_images_active_height ON images(height) WHERE is_deleted = 0;
        CREATE INDEX IF NOT EXISTS idx_prompts_active_title ON prompts(title) WHERE is_deleted = 0;
        "#,
    )?;
    // 幂等加列：`CREATE TABLE IF NOT EXISTS` 只对新库生效，老库需 ALTER。
    // images / prompts 的语义向量列在**同一次迁移**里补齐（相似度检索用）。
    ensure_renamed_column(&conn, "prompts", "note", "remark", "TEXT DEFAULT ''")?;
    ensure_renamed_column(&conn, "images", "note", "remark", "TEXT DEFAULT ''")?;
    ensure_column(&conn, "images", "vec", "BLOB")?;
    ensure_column(&conn, "prompts", "vec", "BLOB")?;
    ensure_column(&conn, "notes", "edit_view", "TEXT NOT NULL DEFAULT 'split'")?;
    Ok(conn)
}

/// 幂等加列：SQLite 没有 `ADD COLUMN IF NOT EXISTS`，先查 `table_info` 再决定是否 ALTER。
fn ensure_column(conn: &Connection, table: &str, column: &str, decl: &str) -> rusqlite::Result<()> {
    let mut stmt = conn.prepare(&format!("PRAGMA table_info({table})"))?;
    let exists = stmt
        .query_map([], |row| row.get::<_, String>(1))?
        .filter_map(Result::ok)
        .any(|name| name == column);
    drop(stmt);
    if !exists {
        conn.execute_batch(&format!("ALTER TABLE {table} ADD COLUMN {column} {decl}"))?;
    }
    Ok(())
}

/// 生成与 prompt-manager 同格式的文本主键："{prefix}_{YYYYMMDDHHmmss}_{随机5位base36}"。
/// 导入 pm 备份时保留其原有 id；此处仅用于本应用新建记录。
pub fn gen_id(prefix: &str) -> String {
    use md5::{Digest, Md5};
    const BASE36: &[u8] = b"0123456789abcdefghijklmnopqrstuvwxyz";
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let digest = Md5::digest(format!("{nanos}").as_bytes());
    let rand_part: String = digest
        .iter()
        .take(5)
        .map(|b| BASE36[(*b as usize) % BASE36.len()] as char)
        .collect();
    let stamp = chrono::Local::now().format("%Y%m%d%H%M%S");
    format!("{prefix}_{stamp}_{rand_part}")
}

/// 提示词主键前缀。
pub const PROMPT_ID_PREFIX: &str = "pmt";
/// 图像主键前缀。
pub const IMAGE_ID_PREFIX: &str = "img";
/// 笔记主键前缀。
pub const NOTE_ID_PREFIX: &str = "note";

/// 数据目录基准：
/// - 环境变量 PAIM_DATA_DIR 优先（e2e 测试用它指向 temp/ 下的隔离目录）；
/// - 开发环境（debug）使用项目根目录下的 paim-data（经编译期路径定位，
///   不依赖进程工作目录——tauri CLI 以 src-tauri 为 cwd 启动 exe）；
/// - 部署环境使用 Windows 默认的应用数据目录。
fn base_data_dir(app: &tauri::AppHandle) -> PathBuf {
    if let Ok(dir) = std::env::var("PAIM_DATA_DIR") {
        if !dir.is_empty() {
            return PathBuf::from(dir);
        }
    }
    if cfg!(debug_assertions) {
        project_root().join("paim-data")
    } else {
        default_data_dir(app)
    }
}

/// 项目根目录（src-tauri 的上级），经 CARGO_MANIFEST_DIR 编译期定位。
pub(crate) fn project_root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .expect("manifest 必有父目录")
        .to_path_buf()
}

/// 数据目录（images 与 paim.db 的父目录）。
pub fn data_dir(app: &tauri::AppHandle) -> PathBuf {
    base_data_dir(app)
}

fn default_data_dir(app: &tauri::AppHandle) -> PathBuf {
    use tauri::Manager;
    app.path()
        .app_data_dir()
        .expect("failed to resolve app data dir")
}

/// 解析数据库文件路径（数据目录基准下）。
pub fn user_db_path(app: &tauri::AppHandle) -> PathBuf {
    base_data_dir(app).join("paim.db")
}

/// 图像存储目录（数据目录基准下）。
pub fn images_dir(app: &tauri::AppHandle) -> PathBuf {
    base_data_dir(app).join("images")
}

/// 库中相对路径（`images.relative_path` / `thumbnail_path`）→ 绝对路径：**唯一拼法**。
///
/// 这两个字段相对**数据目录**（`data_dir`）存储、且用正斜杠（如 `images/202607/img_x.webp`），
/// 因此：
/// - 不要用 `images_dir.join(relative_path)` —— `images_dir` 已含 `images` 段，会拼成
///   `images/images/...`（曾把相似度索引整批打挂）；
/// - 命令层不要再手写 `data_dir(&app).join(...)`，需要 app 时用 [`app_data_path`]。
pub fn data_path(data_dir: &Path, relative_path: &str) -> PathBuf {
    data_dir.join(relative_path.replace('/', std::path::MAIN_SEPARATOR_STR))
}

/// [`data_path`] 的 AppHandle 便捷版。
pub fn app_data_path(app: &tauri::AppHandle, relative_path: &str) -> PathBuf {
    data_path(&data_dir(app), relative_path)
}

/// 缩略图存储目录（数据目录基准下）。
pub fn thumbnails_dir(app: &tauri::AppHandle) -> PathBuf {
    base_data_dir(app).join("thumbnails")
}

/// 临时目录：上传预览图（preview-<tag>）等运行中临时文件，下次正常启动时整体清空。
/// 必须位于数据目录之外：pm 备份导入会把整个数据目录改名让位，本目录若在其内，
/// 显示中的预览图句柄会让改名失败（os error 5）。
/// 注意：pm 备份导入的解压目录不在此处，用的是系统临时目录
/// （见 pm_backup_service.rs 的 create_temp_dir / std::env::temp_dir）。
/// - 开发环境：项目根下 temp/，与 paim-data 平级；
/// - 部署环境：应用缓存目录（Windows 为 `%LOCALAPPDATA%\{identifier}`）下的 `temp/`。
pub fn temp_dir(app: &tauri::AppHandle) -> PathBuf {
    if cfg!(debug_assertions) {
        project_root().join("temp")
    } else {
        use tauri::Manager;
        app.path()
            .app_cache_dir()
            .expect("failed to resolve app cache dir")
            .join("temp")
    }
}

/// 清空临时目录（启动时调用），但跳过带实例标识的前缀：
/// - `e2e-*`/`wv2-*`：e2e 并行 worker 的数据目录与 WebView2 目录；
/// - `preview-*`：各实例的上传预览目录。
/// 这些目录由各自的实例/fixture 自行管理生命周期，清掉会影响别的实例。
pub fn clean_temp_dir(app: &tauri::AppHandle) {
    let root = temp_dir(app);
    let Ok(entries) = std::fs::read_dir(&root) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with("e2e-") || name.starts_with("wv2-") || name.starts_with("preview-") {
            continue;
        }
        let _ = std::fs::remove_dir_all(entry.path());
        let _ = std::fs::remove_file(entry.path());
    }
}

/// 实例标识：e2e 实例取 PAIM_DATA_DIR 的末段（如 e2e-w0），其余为 main。
/// 用于派生 per-instance 的临时子目录（如 preview-<tag>），并行实例互不干扰。
fn instance_tag() -> String {
    std::env::var("PAIM_DATA_DIR")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .and_then(|dir| {
            PathBuf::from(dir)
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
        })
        .unwrap_or_else(|| "main".to_string())
}

/// 上传预览图目录：per-instance（temp/preview-<tag>），避免并行实例启动时
/// 清掉其他实例正在显示的预览图（webview 对显示中的图片持有句柄）。
pub fn preview_dir(app: &tauri::AppHandle) -> PathBuf {
    temp_dir(app).join(format!("preview-{}", instance_tag()))
}

/// 单元测试专用临时目录：<项目根>/temp/test/{name}-{nanos}/。
/// 与应用运行时 temp 同处一体，随应用下次正常启动一并清空，不落系统临时目录。
#[cfg(test)]
pub(crate) fn test_temp_dir(name: &str) -> PathBuf {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let dir = project_root()
        .join("temp")
        .join("test")
        .join(format!("{name}-{nanos}"));
    std::fs::create_dir_all(&dir).expect("创建测试临时目录失败");
    dir
}

/// 数据集切换防呆的核心检查：激活数据目录不存在时，
/// 扫描其父目录下「<数据目录名>.」前缀的兄弟目录，返回发现的备用数据集目录名。
/// 非空即视为切换未完成，调用方应提示用户而不是静默创建空库。
fn pending_switch_datasets_at(base: &Path) -> Vec<String> {
    if base.exists() {
        return Vec::new();
    }
    let Some(name) = base.file_name().and_then(|n| n.to_str()) else {
        return Vec::new();
    };
    let Some(parent) = base.parent() else {
        return Vec::new();
    };
    let prefix = format!("{name}.");
    let Ok(entries) = std::fs::read_dir(parent) else {
        return Vec::new();
    };
    let mut found = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        if let Some(n) = path.file_name().and_then(|n| n.to_str()) {
            if n.starts_with(&prefix) {
                found.push(n.to_string());
            }
        }
    }
    found.sort();
    found
}

/// 见 [`pending_switch_datasets_at`]。
pub fn pending_switch_datasets(app: &tauri::AppHandle) -> Vec<String> {
    pending_switch_datasets_at(&base_data_dir(app))
}

// ---- Tauri commands ----

#[tauri::command]
#[specta::specta]
pub fn get_data_dir(app: tauri::AppHandle) -> String {
    data_dir(&app).to_string_lossy().into_owned()
}

/// 在资源管理器中打开数据目录。
/// 必须 async + 阻塞池：不带 `async` 的命令在宿主主线程内联执行，Shell 调用一旦长时间不返回
/// 就会冻结窗口消息循环（与 `open_image_location` 同类的「长阻塞放错位置」，见 docs/lessons.md 第 12 / 28 节）。
#[tauri::command]
#[specta::specta]
pub async fn open_data_dir(app: tauri::AppHandle) -> Result<(), AppError> {
    let dir = data_dir(&app);
    crate::infra::task::spawn_blocking("打开数据目录", move || {
        crate::infra::shell_explorer::open_in_explorer(&dir)
    })
    .await
}

/// 在资源管理器中定位并选中指定图像的本地保存文件（「打开本地保存位置」）。
/// 按图像 id 查库取得真实 relative_path（与前端拼接解耦，杜绝路径拼错）。
#[tauri::command]
#[specta::specta]
pub async fn open_image_location(
    app: tauri::AppHandle,
    db: State<'_, BkDb>,
    id: String,
) -> Result<(), AppError> {
    // 锁内只取路径，**绝不**在持锁闭包里做 Shell 调用：
    // `SHOpenFolderAndSelectItems` 是长阻塞的 STA COM 调用，一旦卡住会把单连接的全局锁一直占住，
    // 之后所有 DB 命令（首当其冲是详情页保存）全在取锁处排队等死（见 docs/lessons.md 第 12 / 28 节）。
    let query_id = id.clone();
    let (rel, file_name) = blocking(&db, move |conn| {
        let row: Option<(String, String)> = conn
            .query_row(
                "SELECT relative_path, file_name FROM images WHERE id = ?1",
                rusqlite::params![query_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(|e| AppError::Message(e.to_string()))?;
        row.filter(|(s, _)| !s.is_empty())
            .ok_or_else(|| AppError::Message("图像不存在或缺少保存路径".into()))
    })
    .await?;

    // 锁已释放，再跑 Shell（纯系统调用，走阻塞池而不是主线程 / async 工作线程）
    crate::infra::task::spawn_blocking("打开本地保存位置", move || {
        let full = app_data_path(&app, &rel);
        if !full.exists() {
            crate::log_warn!(
                "image_missing: id={id} file_name={file_name} caller=open_image_location"
            );
        }
        crate::infra::shell_explorer::reveal_in_explorer(&full)
    })
    .await
}

/// 批量切换收藏（对齐 pm：集合级 `1 - is_favorite` 一次 SQL，收藏↔取消收藏）
fn toggle_favorite(conn: &Connection, table: &str, ids: &[String]) -> Result<usize, AppError> {
    if ids.is_empty() {
        return Ok(0);
    }
    let placeholders = vec!["?"; ids.len()].join(",");
    conn.execute(
        &format!("UPDATE {table} SET is_favorite = 1 - is_favorite WHERE id IN ({placeholders})"),
        rusqlite::params_from_iter(ids.iter()),
    )
    .map_err(|e| AppError::Message(e.to_string()))
}

#[tauri::command]
#[specta::specta]
pub async fn batch_toggle_image_favorite(
    db: State<'_, BkDb>,
    ids: Vec<String>,
) -> Result<usize, AppError> {
    blocking(&db, move |conn| toggle_favorite(conn, "images", &ids)).await
}

#[tauri::command]
#[specta::specta]
pub async fn batch_toggle_prompt_favorite(
    db: State<'_, BkDb>,
    ids: Vec<String>,
) -> Result<usize, AppError> {
    blocking(&db, move |conn| toggle_favorite(conn, "prompts", &ids)).await
}

#[cfg(test)]
#[path = "db.test.rs"]
mod tests;
