//! 笔记命令层：薄适配，从 managed state 取连接，转调领域服务。

use crate::domain::note_service;
use crate::infra::db::{self, BkDb};
use crate::infra::error::AppError;
use tauri::State;

#[tauri::command]
#[specta::specta]
pub async fn list_notes_page(
    db: State<'_, BkDb>,
    query: note_service::NoteListQuery,
) -> Result<note_service::PaginatedNotes, AppError> {
    db::blocking(&db, move |conn| {
        note_service::list_page(conn, &query).map_err(|e| AppError::Message(e.to_string()))
    })
    .await
}

/// 同条件只取 id（全选 / 反选 / 批量操作用）。
#[tauri::command]
#[specta::specta]
pub async fn list_note_ids(
    db: State<'_, BkDb>,
    query: note_service::NoteListQuery,
) -> Result<Vec<String>, AppError> {
    db::blocking(&db, move |conn| {
        note_service::list_ids(conn, &query).map_err(|e| AppError::Message(e.to_string()))
    })
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn list_trashed_notes(
    db: State<'_, BkDb>,
) -> Result<Vec<note_service::NoteCard>, AppError> {
    db::blocking(&db, move |conn| {
        note_service::list_trashed(conn).map_err(|e| AppError::Message(e.to_string()))
    })
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn get_note(
    db: State<'_, BkDb>,
    id: String,
) -> Result<note_service::NoteDetail, AppError> {
    db::blocking(&db, move |conn| {
        note_service::get(conn, &id)
            .map_err(|e| AppError::Message(e.to_string()))?
            .ok_or_else(|| AppError::Message("笔记不存在".into()))
    })
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn create_note(
    db: State<'_, BkDb>,
    title: String,
    content_md: String,
) -> Result<note_service::NoteDetail, AppError> {
    db::blocking(&db, move |conn| {
        note_service::create(conn, &title, &content_md)
            .map_err(|e| AppError::Message(e.to_string()))
    })
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn update_note(
    db: State<'_, BkDb>,
    id: String,
    title: String,
    content_md: String,
) -> Result<note_service::NoteDetail, AppError> {
    db::blocking(&db, move |conn| {
        note_service::update(conn, &id, &title, &content_md)
            .map_err(|e| AppError::Message(e.to_string()))
    })
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn set_note_edit_view(
    db: State<'_, BkDb>,
    id: String,
    edit_view: note_service::NoteEditView,
) -> Result<(), AppError> {
    db::blocking(&db, move |conn| {
        note_service::set_edit_view(conn, &id, edit_view)
            .map_err(|e| AppError::Message(e.to_string()))
    })
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn delete_note(db: State<'_, BkDb>, id: String) -> Result<(), AppError> {
    db::blocking(&db, move |conn| {
        note_service::soft_delete(conn, &id).map_err(|e| AppError::Message(e.to_string()))
    })
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn restore_note(db: State<'_, BkDb>, id: String) -> Result<(), AppError> {
    db::blocking(&db, move |conn| {
        note_service::restore(conn, &id).map_err(|e| AppError::Message(e.to_string()))
    })
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn purge_note(db: State<'_, BkDb>, id: String) -> Result<(), AppError> {
    db::blocking(&db, move |conn| {
        note_service::purge(conn, &id).map_err(|e| AppError::Message(e.to_string()))
    })
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn restore_all_notes(db: State<'_, BkDb>) -> Result<usize, AppError> {
    db::blocking(&db, move |conn| {
        note_service::restore_all(conn).map_err(|e| AppError::Message(e.to_string()))
    })
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn empty_note_trash(db: State<'_, BkDb>) -> Result<usize, AppError> {
    db::blocking(&db, move |conn| {
        note_service::empty_trash(conn).map_err(|e| AppError::Message(e.to_string()))
    })
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn batch_delete_notes(db: State<'_, BkDb>, ids: Vec<String>) -> Result<usize, AppError> {
    db::blocking(&db, move |conn| {
        note_service::batch_soft_delete(conn, &ids).map_err(|e| AppError::Message(e.to_string()))
    })
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn batch_toggle_note_favorite(
    db: State<'_, BkDb>,
    ids: Vec<String>,
) -> Result<usize, AppError> {
    db::blocking(&db, move |conn| {
        note_service::batch_toggle_favorite(conn, &ids)
            .map_err(|e| AppError::Message(e.to_string()))
    })
    .await
}
