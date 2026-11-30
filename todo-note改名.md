# todo

## 使用说明

- 本文件仅供临时性的进度追踪，其它文件不得引用
- todo 部分按照 [] 格式书写，并根据实现进度更新；背景等其他部分可以自由填写
- 新增时，在下方增加一个二级标题

## note / memo 改名

背景：先清掉旧的 `note`（备注），再让 `note` 专指笔记；旧 `memo` 全部下线。

- [x] 1. 处理 ARIA role：`note` 改为合法语义角色，不伪造 `remark`
- [x] 2. 备注字段 `note` → `remark`（SQL / Rust / TS / Vue / e2e / 文档）
- [x] 3. 笔记实体 `memo` → `笔记 / note`（DB / 命令 / 类型 / 路由 / 组件 / CSS / 文档）
- [x] 4. SQLite v6 迁移：表、列、ID、备注列、旧备份兼容
- [x] 5. 旧偏好键与旧路由兼容处理：不保留旧界面状态兼容层
- [x] 6. e2e / Rust 单测 / 文档全面同步
- [x] 7. bindings 重生成、质量门、全仓命名残留检查

### 允许的旧名残留

- `src-tauri/src/infra/db.rs`：v5 及更早库的表 / 列 / ID 迁移逻辑。
- `src-tauri/src/infra/db.test.rs`：旧 schema 迁移测试夹具。
- `src-tauri/src/domain/pm_backup_service.rs` 与对应测试：PM 源库真实列名仍为 `note`，导入时映射到 `remark`。
- 本文件：改名任务说明。

除以上位置外，不得再出现 `memo` / `备忘录`；`note` 只表示笔记实体，备注只使用 `remark`。
