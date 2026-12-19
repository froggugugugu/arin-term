// openURL_configuration_completionHandler もコメントなら違反にしない
fn variants(ws: &NSWorkspace, url: &NSURL, urls: &NSArray<NSURL>, config: &Config) {
    ws.openURL_configuration_completionHandler(url, config, None);
    ws.openURLs_withApplicationAtURL_configuration_completionHandler(urls, url, config, None);
}
