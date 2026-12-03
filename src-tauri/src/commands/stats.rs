//! 统计命令层：薄适配，从 managed state 取连接，转调 statistics_service。

use crate::domain::statistics_service::{self, Statistics};
use crate::infra::db::{self, BkDb};
use crate::infra::error::AppError;

use tauri::State;

/// 返回全局数据统计（基础计数 + 两域特殊标签计数），每次调用实时查询。
#[tauri::command]
#[specta::specta]
pub async fn get_statistics(db: State<'_, BkDb>) -> Result<Statistics, AppError> {
    db::blocking(&db, move |conn| {
        statistics_service::get(conn).map_err(|e| AppError::Message(e.to_string()))
    })
    .await
}
