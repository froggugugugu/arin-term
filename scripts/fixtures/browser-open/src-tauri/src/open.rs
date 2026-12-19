// openURL はコメントなら違反にしない
fn open(url: &NSURL) {
    let _ = NSWorkspace::sharedWorkspace().openURL(url);
}
