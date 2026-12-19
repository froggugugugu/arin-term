fn request(url: &NSURL) -> bool {
    NSWorkspace::sharedWorkspace().openURL(url)
}
