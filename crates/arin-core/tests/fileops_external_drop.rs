//! Finder などアプリの外から落とされた項目のコピー(`FileOperationService::copy_external_drop`・`ExternalDrop`)。
//! FR-031 の前半、計画書 T60a、ADR-028。
//!
//! 偽のファイルシステムは上書きと削除を求められると panic するので、その経路が無いことも同時に確かめる。

#[path = "support/fake_fs.rs"]
mod fake_fs;

use std::path::{Path, PathBuf};

use arin_core::fileops::external_drop::{ExternalDrop, MAX_EXTERNAL_DROP_ITEMS};
use arin_core::fileops::service::FileOperationService;
use arin_core::fileops::{ConflictResolution, FileOpOutcome, NotAllowedReason};
use arin_core::paths::RelPath;
use fake_fs::{Call, FakeFs};

const ROOT: &str = "/x/app";

fn rel(text: &str) -> RelPath {
    RelPath::parse(text).unwrap_or_else(|e| panic!("{text:?} を読めなかった: {e}"))
}

fn root() -> &'static Path {
    Path::new(ROOT)
}

fn drop_of(paths: &[&str]) -> ExternalDrop {
    ExternalDrop::new(paths.iter().map(PathBuf::from).collect())
}

fn done(select: &str) -> FileOpOutcome {
    FileOpOutcome::Done {
        select: Some(rel(select)),
    }
}

fn sample() -> FakeFs {
    FakeFs::new()
        .dir("/x/app/src")
        .file("/x/app/docs/a.md")
        .file("/Users/me/Desktop/photo.png")
        .file("/Users/me/Desktop/a.md")
        .dir("/Users/me/Desktop/folder")
        .file("/Users/me/Desktop/folder/inner.txt")
}

/// 元(外の項目)に変える操作が 1 つも無い(コピーと読むだけ)。
fn assert_source_untouched(fs: &FakeFs) {
    for call in fs.mutations() {
        match call {
            Call::Copy(_, to) => assert!(to.starts_with(ROOT), "写す先はプロジェクトの中: {to:?}"),
            Call::Trash(path) => assert!(
                path.starts_with(ROOT),
                "ゴミ箱に入れるのは置く先の既存だけ: {path:?}"
            ),
            other => panic!("外からのドロップはコピーだけ: {other:?}"),
        }
    }
    assert!(fs.exists("/Users/me/Desktop/photo.png"));
}

#[test]
fn 落とした項目は置く先のフォルダへ写し元は残す() {
    let fs = sample();
    let service = FileOperationService::new(&fs);
    let drop = drop_of(&["/Users/me/Desktop/photo.png", "/Users/me/Desktop/folder"]);

    let report = service.copy_external_drop(&drop, root(), &rel("src"), None);

    assert_eq!(report.outcome, done("src/photo.png"));
    assert!(fs.exists("/x/app/src/photo.png"));
    assert!(fs.exists("/x/app/src/folder/inner.txt"));
    assert!(fs.exists("/Users/me/Desktop/folder/inner.txt"));
    assert_source_untouched(&fs);
}

#[test]
fn ルートへも写せる() {
    let fs = sample();
    let service = FileOperationService::new(&fs);
    let report = service.copy_external_drop(
        &drop_of(&["/Users/me/Desktop/photo.png"]),
        root(),
        &rel(""),
        None,
    );
    assert_eq!(report.outcome, done("photo.png"));
    assert!(fs.exists("/x/app/photo.png"));
}

#[test]
fn 同じ名前があれば何も写さずに件数付きの衝突を返し対処を付けて呼び直せる() {
    let fs = sample();
    let service = FileOperationService::new(&fs);
    let mut drop = drop_of(&["/Users/me/Desktop/photo.png", "/Users/me/Desktop/a.md"]);

    let report = service.copy_external_drop(&drop, root(), &rel("docs"), None);
    assert_eq!(
        report.outcome,
        FileOpOutcome::Conflict {
            name: "a.md".to_owned(),
            total: 1
        }
    );
    assert!(fs.mutations().is_empty(), "衝突したら何も置かない");
    drop.settle(&report);

    let report = service.copy_external_drop(
        &drop,
        root(),
        &rel("docs"),
        Some(ConflictResolution::KeepBoth),
    );
    assert_eq!(report.outcome, done("docs/photo.png"));
    assert!(fs.exists("/x/app/docs/a 2.md"));
    assert_source_untouched(&fs);
}

#[test]
fn 衝突のあとの呼び直しは最初の置く先でだけ受ける() {
    let fs = sample().file("/x/app/src/a.md");
    let service = FileOperationService::new(&fs);
    let mut drop = drop_of(&["/Users/me/Desktop/a.md"]);

    let report = service.copy_external_drop(&drop, root(), &rel("docs"), None);
    assert!(
        matches!(report.outcome, FileOpOutcome::Conflict { .. }),
        "{report:?}"
    );
    drop.settle(&report);
    // 1 項目は写そうとして衝突を知る(偽のファイルシステムはその試みも記録する)。
    let before = fs.mutations();

    // 別の置く先(src。ここにも同じ名前がある)へ同じ預かりを写させない。
    for resolution in [None, Some(ConflictResolution::KeepBoth)] {
        let report = service.copy_external_drop(&drop, root(), &rel("src"), resolution);
        assert!(
            matches!(report.outcome, FileOpOutcome::Failed { .. }),
            "{report:?}"
        );
    }
    let report = service.copy_external_drop(&drop, root(), &rel(""), None);
    assert!(
        matches!(report.outcome, FileOpOutcome::Failed { .. }),
        "{report:?}"
    );
    assert_eq!(fs.mutations(), before, "別の置く先へ写した");

    // 最初の置く先なら受ける。
    let report = service.copy_external_drop(
        &drop,
        root(),
        &rel("docs"),
        Some(ConflictResolution::KeepBoth),
    );
    assert_eq!(report.outcome, done("docs/a 2.md"));
}

#[test]
fn 置き換えは既存をゴミ箱に入れてから写す() {
    let fs = sample();
    let service = FileOperationService::new(&fs);
    let drop = drop_of(&["/Users/me/Desktop/a.md"]);

    let report = service.copy_external_drop(
        &drop,
        root(),
        &rel("docs"),
        Some(ConflictResolution::Replace),
    );

    assert_eq!(report.outcome, done("docs/a.md"));
    assert_eq!(fs.trashed(), vec![PathBuf::from("/x/app/docs/a.md")]);
    assert_source_untouched(&fs);
}

#[test]
fn 途中で衝突したら置き終えた項目を呼び直しで飛ばす() {
    // 事前の検査のあと、2 つめを写す前に外から同じ名前が作られた。
    let fs = sample().after_call_file(
        Call::Copy(
            PathBuf::from("/Users/me/Desktop/photo.png"),
            PathBuf::from("/x/app/src/photo.png"),
        ),
        "/x/app/src/a.md",
    );
    let service = FileOperationService::new(&fs);
    let mut drop = drop_of(&["/Users/me/Desktop/photo.png", "/Users/me/Desktop/a.md"]);

    let report = service.copy_external_drop(&drop, root(), &rel("src"), None);
    assert!(
        matches!(report.outcome, FileOpOutcome::Conflict { .. }),
        "{report:?}"
    );
    assert_eq!(report.done, 1);
    drop.settle(&report);
    assert_eq!(drop.skip_for(Path::new("/x/app/src")), Some(1));
    assert_eq!(
        drop.skip_for(Path::new("/x/app/docs")),
        None,
        "違う置く先では受けない"
    );

    let report = service.copy_external_drop(
        &drop,
        root(),
        &rel("src"),
        Some(ConflictResolution::KeepBoth),
    );
    assert_eq!(report.outcome, done("src/a 2.md"));
    assert!(
        !fs.exists("/x/app/src/photo 2.png"),
        "置き終えた項目はもう一度写さない"
    );
}

#[test]
fn 置く先はプロジェクトの範囲の検査を通す() {
    let fs = sample().link("/x/app/out", "/Users/me/Desktop");
    let service = FileOperationService::new(&fs);
    let report = service.copy_external_drop(
        &drop_of(&["/Users/me/Desktop/photo.png"]),
        root(),
        &rel("out"),
        None,
    );
    assert!(
        matches!(
            report.outcome,
            FileOpOutcome::NotAllowed { .. }
                | FileOpOutcome::Failed { .. }
                | FileOpOutcome::NotFound
        ),
        "{report:?}"
    );
    assert!(fs.mutations().is_empty());
}

#[test]
fn フォルダを自分の中へは写さない() {
    let fs = sample().dir("/x/app/src/sub");
    let service = FileOperationService::new(&fs);
    let report =
        service.copy_external_drop(&drop_of(&["/x/app/src"]), root(), &rel("src/sub"), None);
    assert_eq!(
        report.outcome,
        FileOpOutcome::NotAllowed {
            reason: NotAllowedReason::IntoDescendant
        }
    );
    assert!(fs.mutations().is_empty());
}

#[test]
fn 置き換えで元そのものをゴミ箱に入れない() {
    // プロジェクトの中の項目を、それがあるフォルダへ落とした(自分と衝突する)。
    let fs = sample();
    let service = FileOperationService::new(&fs);
    let report = service.copy_external_drop(
        &drop_of(&["/x/app/docs/a.md"]),
        root(),
        &rel("docs"),
        Some(ConflictResolution::Replace),
    );
    assert!(
        matches!(report.outcome, FileOpOutcome::Failed { .. }),
        "{report:?}"
    );
    assert!(fs.trashed().is_empty());
    assert!(fs.exists("/x/app/docs/a.md"));
}

#[test]
fn シンボリックリンクはリンク自体を写し先をたどらない() {
    let fs = sample()
        .file("/Users/me/Library/huge.bin")
        .link("/Users/me/Desktop/big", "/Users/me/Library");
    let service = FileOperationService::new(&fs);
    let report = service.copy_external_drop(
        &drop_of(&["/Users/me/Desktop/big"]),
        root(),
        &rel("src"),
        None,
    );
    assert_eq!(report.outcome, done("src/big"));
    assert!(
        fs.mutations().contains(&Call::Copy(
            PathBuf::from("/Users/me/Desktop/big"),
            PathBuf::from("/x/app/src/big")
        )),
        "リンクのパスのまま写す(先のパスに置き換えない)"
    );
}

#[test]
fn 壊れたリンクなど写せない種類は何も写さない() {
    let fs = sample().link("/Users/me/Desktop/broken", "/nowhere");
    let service = FileOperationService::new(&fs);
    let report = service.copy_external_drop(
        &drop_of(&["/Users/me/Desktop/photo.png", "/Users/me/Desktop/broken"]),
        root(),
        &rel("src"),
        None,
    );
    assert!(
        matches!(report.outcome, FileOpOutcome::Failed { .. }),
        "{report:?}"
    );
    assert!(fs.mutations().is_empty());
}

#[test]
fn 無い項目と相対パスは写さない() {
    let fs = sample();
    let service = FileOperationService::new(&fs);
    let report = service.copy_external_drop(
        &drop_of(&["/Users/me/Desktop/gone.txt"]),
        root(),
        &rel("src"),
        None,
    );
    assert_eq!(report.outcome, FileOpOutcome::NotFound);
    let report = service.copy_external_drop(&drop_of(&["photo.png"]), root(), &rel("src"), None);
    assert!(
        matches!(report.outcome, FileOpOutcome::Failed { .. }),
        "{report:?}"
    );
    assert!(fs.mutations().is_empty());
}

#[test]
fn 名前に制御文字や書式の文字を含む項目があればファイルシステムに触れずに失敗する() {
    for name in ["a\nb.txt", "a\u{202e}txt.exe", "a\u{200b}.txt"] {
        let fs = sample();
        let service = FileOperationService::new(&fs);
        let path = format!("/Users/me/Desktop/{name}");
        let report = service.copy_external_drop(
            &drop_of(&["/Users/me/Desktop/photo.png", &path]),
            root(),
            &rel("src"),
            None,
        );
        assert!(
            matches!(report.outcome, FileOpOutcome::Failed { .. }),
            "{name:?}"
        );
        assert!(fs.calls().is_empty(), "{name:?}");
    }
}

#[test]
fn 項目が多すぎるドロップと空のドロップは何もしない() {
    let fs = sample();
    let service = FileOperationService::new(&fs);
    let many: Vec<String> = (0..=MAX_EXTERNAL_DROP_ITEMS)
        .map(|i| format!("/Users/me/Desktop/{i}.txt"))
        .collect();
    let many: Vec<&str> = many.iter().map(String::as_str).collect();
    let report = service.copy_external_drop(&drop_of(&many), root(), &rel("src"), None);
    assert!(matches!(report.outcome, FileOpOutcome::Failed { .. }));
    let report = service.copy_external_drop(&drop_of(&[]), root(), &rel("src"), None);
    assert_eq!(report.outcome, FileOpOutcome::Done { select: None });
    assert!(fs.calls().is_empty());
}
