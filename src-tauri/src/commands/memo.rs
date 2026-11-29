//! 备忘录命令层：薄适配，从 managed state 取连接，转调领域服务。

use crate::domain::memo_service;
use crate::infra::db::{self, BkDb};
use crate::infra::error::AppError;
use tauri::State;

#[tauri::command]
#[specta::specta]
pub async fn list_memos_page(
    db: State<'_, BkDb>,
    query: memo_service::MemoListQuery,
) -> Result<memo_service::PaginatedMemos, AppError> {
    db::blocking(&db, move |conn| {
        memo_service::list_page(conn, &query).map_err(|e| AppError::Message(e.to_string()))
    })
    .await
}

/// 同条件只取 id（全选 / 反选 / 批量操作用）。
#[tauri::command]
#[specta::specta]
pub async fn list_memo_ids(
    db: State<'_, BkDb>,
    query: memo_service::MemoListQuery,
) -> Result<Vec<String>, AppError> {
    db::blocking(&db, move |conn| {
        memo_service::list_ids(conn, &query).map_err(|e| AppError::Message(e.to_string()))
    })
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn list_trashed_memos(
    db: State<'_, BkDb>,
) -> Result<Vec<memo_service::MemoCard>, AppError> {
    db::blocking(&db, move |conn| {
        memo_service::list_trashed(conn).map_err(|e| AppError::Message(e.to_string()))
    })
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn get_memo(
    db: State<'_, BkDb>,
    id: String,
) -> Result<memo_service::MemoDetail, AppError> {
    db::blocking(&db, move |conn| {
        memo_service::get(conn, &id)
            .map_err(|e| AppError::Message(e.to_string()))?
            .ok_or_else(|| AppError::Message("备忘录不存在".into()))
    })
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn create_memo(
    db: State<'_, BkDb>,
    title: String,
    content_md: String,
) -> Result<memo_service::MemoDetail, AppError> {
    db::blocking(&db, move |conn| {
        memo_service::create(conn, &title, &content_md)
            .map_err(|e| AppError::Message(e.to_string()))
    })
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn update_memo(
    db: State<'_, BkDb>,
    id: String,
    title: String,
    content_md: String,
) -> Result<memo_service::MemoDetail, AppError> {
    db::blocking(&db, move |conn| {
        memo_service::update(conn, &id, &title, &content_md)
            .map_err(|e| AppError::Message(e.to_string()))
    })
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn set_memo_edit_view(
    db: State<'_, BkDb>,
    id: String,
    edit_view: memo_service::MemoEditView,
) -> Result<(), AppError> {
    db::blocking(&db, move |conn| {
        memo_service::set_edit_view(conn, &id, edit_view)
            .map_err(|e| AppError::Message(e.to_string()))
    })
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn delete_memo(db: State<'_, BkDb>, id: String) -> Result<(), AppError> {
    db::blocking(&db, move |conn| {
        memo_service::soft_delete(conn, &id).map_err(|e| AppError::Message(e.to_string()))
    })
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn restore_memo(db: State<'_, BkDb>, id: String) -> Result<(), AppError> {
    db::blocking(&db, move |conn| {
        memo_service::restore(conn, &id).map_err(|e| AppError::Message(e.to_string()))
    })
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn purge_memo(db: State<'_, BkDb>, id: String) -> Result<(), AppError> {
    db::blocking(&db, move |conn| {
        memo_service::purge(conn, &id).map_err(|e| AppError::Message(e.to_string()))
    })
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn restore_all_memos(db: State<'_, BkDb>) -> Result<usize, AppError> {
    db::blocking(&db, move |conn| {
        memo_service::restore_all(conn).map_err(|e| AppError::Message(e.to_string()))
    })
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn empty_memo_trash(db: State<'_, BkDb>) -> Result<usize, AppError> {
    db::blocking(&db, move |conn| {
        memo_service::empty_trash(conn).map_err(|e| AppError::Message(e.to_string()))
    })
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn batch_toggle_memo_favorite(
    db: State<'_, BkDb>,
    ids: Vec<String>,
) -> Result<usize, AppError> {
    db::blocking(&db, move |conn| {
        memo_service::batch_toggle_favorite(conn, &ids)
            .map_err(|e| AppError::Message(e.to_string()))
    })
    .await
}
