fn request(url: &NSURL) -> bool {
    NSWorkspace::sharedWorkspace().openURL(url)
}

fn request_with(url: &NSURL, config: &Config) {
    NSWorkspace::sharedWorkspace().openURL_configuration_completionHandler(url, config, None);
}
