// onDragDropEvent と tauri://drag-drop はコメントなら違反にしない
export function listenDrops(webview: any, listen: any, TauriEvent: any) {
  webview.onDragDropEvent(() => {});
  listen(TauriEvent.DRAG_DROP, () => {});
  listen("tauri://drag-over", () => {});
}
