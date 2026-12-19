//! 複製(FR-034、計画 T59e、ADR-024 の【要確認】7 の A)。
//!
//! 名前の規則(`duplicate_name`)と、手順(`FileOperationService::duplicate`)。手順は既存のコピーの口
//! (`FileSystemPort::copy_entry`。置く先に同じ名前があれば何も変えずに失敗する)だけを使い、上書き・削除・ゴミ箱を
//! 呼ばないことを、偽のファイルシステム(上書きと削除を求められると panic する)で確かめる。

#[path = "support/fake_fs.rs"]
mod fake_fs;

use std::path::{Path, PathBuf};

use arin_core::fileops::name::MAX_NAME_BYTES;
use arin_core::fileops::service::FileOperationService;
use arin_core::fileops::unique::{MAX_DUPLICATE_NUMBER, duplicate_name};
use arin_core::fileops::{FileOpOutcome, InvalidNameReason, NotAllowedReason};
use arin_core::paths::RelPath;
use arin_core::ports::fs::{EntryKind, FsError};
use fake_fs::{Call, FakeFs};

const ROOT: &str = "/x/app";

fn rel(text: &str) -> RelPath {
    RelPath::parse(text).unwrap_or_else(|e| panic!("{text:?} を読めなかった: {e}"))
}

fn p(text: &str) -> PathBuf {
    PathBuf::from(text)
}

fn root() -> &'static Path {
    Path::new(ROOT)
}

fn done(select: &str) -> FileOpOutcome {
    FileOpOutcome::Done {
        select: Some(rel(select)),
    }
}

fn copies(fs: &FakeFs) -> Vec<(PathBuf, PathBuf)> {
    fs.mutations()
        .into_iter()
        .map(|call| match call {
            Call::Copy(from, to) => (from, to),
            other => panic!("複製はコピーだけを呼ぶ: {other:?}"),
        })
        .collect()
}

// ---- 名前の規則 ----

#[test]
fn ファイルの複製の名前は拡張子の前に_のコピー_を足し_2_つめから番号を付ける() {
    let file = EntryKind::File;
    assert_eq!(
        duplicate_name("a.ts", file, 1),
        Ok("a のコピー.ts".to_owned())
    );
    assert_eq!(
        duplicate_name("a.ts", file, 2),
        Ok("a のコピー 2.ts".to_owned())
    );
    assert_eq!(
        duplicate_name("a.ts", file, 10),
        Ok("a のコピー 10.ts".to_owned())
    );
}

#[test]
fn 拡張子の無い名前と隠しファイルは末尾に足す() {
    let file = EntryKind::File;
    assert_eq!(
        duplicate_name("Makefile", file, 1),
        Ok("Makefile のコピー".to_owned())
    );
    assert_eq!(
        duplicate_name(".env", file, 1),
        Ok(".env のコピー".to_owned())
    );
    assert_eq!(
        duplicate_name(".env", file, 3),
        Ok(".env のコピー 3".to_owned())
    );
    // 隠しファイルにも拡張子があれば、その前に足す。
    assert_eq!(
        duplicate_name(".eslintrc.json", file, 1),
        Ok(".eslintrc のコピー.json".to_owned())
    );
}

#[test]
fn 点が複数ある名前は最後の点の前に足す() {
    assert_eq!(
        duplicate_name("a.tar.gz", EntryKind::File, 1),
        Ok("a.tar のコピー.gz".to_owned())
    );
}

#[test]
fn フォルダとフォルダへのリンクは点があっても末尾に足す() {
    assert_eq!(
        duplicate_name("docs", EntryKind::Directory, 1),
        Ok("docs のコピー".to_owned())
    );
    assert_eq!(
        duplicate_name("v1.2", EntryKind::Directory, 2),
        Ok("v1.2 のコピー 2".to_owned())
    );
    assert_eq!(
        duplicate_name("lib.d", EntryKind::DirectoryLink, 1),
        Ok("lib.d のコピー".to_owned())
    );
    // ファイルへのリンクはファイルと同じ。
    assert_eq!(
        duplicate_name("a.ts", EntryKind::FileLink, 1),
        Ok("a のコピー.ts".to_owned())
    );
}

#[test]
fn 足すと_255_バイトを超える名前は_長すぎる_にする() {
    // 「 のコピー」は 13 バイト(空白 1 + 3 文字 × 4)。
    let fits = format!("{}.ts", "a".repeat(MAX_NAME_BYTES - 13 - 3));
    assert_eq!(
        duplicate_name(&fits, EntryKind::File, 1).map(|n| n.len()),
        Ok(MAX_NAME_BYTES)
    );
    assert_eq!(
        duplicate_name(&fits, EntryKind::File, 2),
        Err(InvalidNameReason::TooLong)
    );
    let long = format!("{}.ts", "a".repeat(MAX_NAME_BYTES - 13 - 2));
    assert_eq!(
        duplicate_name(&long, EntryKind::File, 1),
        Err(InvalidNameReason::TooLong)
    );
}

#[test]
fn 元の名前が正しくなければ理由を返す() {
    assert_eq!(
        duplicate_name("", EntryKind::File, 1),
        Err(InvalidNameReason::Empty)
    );
    assert_eq!(
        duplicate_name("a/b", EntryKind::File, 1),
        Err(InvalidNameReason::ContainsSlash)
    );
}

// ---- 手順 ----

fn sample() -> FakeFs {
    FakeFs::new()
        .file("/x/app/src/a.ts")
        .dir("/x/app/docs")
        .file("/x/app/docs/guide.md")
        .file("/x/outside/secret.txt")
}

#[test]
fn 複製は同じフォルダに_のコピー_の名前で写し_元は残す() {
    let fs = sample();
    let service = FileOperationService::new(&fs);

    assert_eq!(
        service.duplicate(root(), &rel("src/a.ts")),
        done("src/a のコピー.ts")
    );
    assert!(fs.exists("/x/app/src/a.ts"));
    assert!(fs.exists("/x/app/src/a のコピー.ts"));
    assert_eq!(
        copies(&fs),
        vec![(p("/x/app/src/a.ts"), p("/x/app/src/a のコピー.ts"))]
    );
}

#[test]
fn もう一度複製すると番号付きの名前になり_既存は上書きしない() {
    let fs = sample();
    let service = FileOperationService::new(&fs);

    assert_eq!(
        service.duplicate(root(), &rel("src/a.ts")),
        done("src/a のコピー.ts")
    );
    assert_eq!(
        service.duplicate(root(), &rel("src/a.ts")),
        done("src/a のコピー 2.ts")
    );
    assert_eq!(
        service.duplicate(root(), &rel("src/a.ts")),
        done("src/a のコピー 3.ts")
    );
    // どの呼び出しも空いている名前にだけ置く。
    assert_eq!(copies(&fs).len(), 3);
}

#[test]
fn ルートの直下とフォルダの複製() {
    let fs = sample();
    let service = FileOperationService::new(&fs);

    assert_eq!(
        service.duplicate(root(), &rel("docs")),
        done("docs のコピー")
    );
    assert!(fs.exists("/x/app/docs のコピー/guide.md"));
}

#[test]
fn 調べたあとに同じ名前ができていたら置き換えずに次の番号へ進む() {
    // 一覧を読んだ直後に、外から「a のコピー.ts」が作られる。
    let fs = sample().after_call_file(Call::ReadDir(p("/x/app/src")), "/x/app/src/a のコピー.ts");
    let service = FileOperationService::new(&fs);

    assert_eq!(
        service.duplicate(root(), &rel("src/a.ts")),
        done("src/a のコピー 2.ts")
    );
    assert!(fs.trashed().is_empty());
}

#[test]
fn 番号が上限まで埋まっていたら何も変えずに失敗を返す() {
    let mut fs = sample().file("/x/app/src/a のコピー.ts");
    for n in 2..=MAX_DUPLICATE_NUMBER {
        fs = fs.file(&format!("/x/app/src/a のコピー {n}.ts"));
    }
    let service = FileOperationService::new(&fs);

    let outcome = service.duplicate(root(), &rel("src/a.ts"));

    match &outcome {
        FileOpOutcome::Failed { message } => assert!(message.contains("複製"), "{message}"),
        other => panic!("失敗を返す: {other:?}"),
    }
    assert!(fs.mutations().is_empty(), "{:?}", fs.mutations());
}

#[test]
fn 名前が長すぎて足せなければ何も変えない() {
    let name = format!("{}.ts", "a".repeat(MAX_NAME_BYTES - 3));
    let fs = sample().file(&format!("/x/app/src/{name}"));
    let service = FileOperationService::new(&fs);

    assert_eq!(
        service.duplicate(root(), &rel(&format!("src/{name}"))),
        FileOpOutcome::InvalidName {
            reason: InvalidNameReason::TooLong
        }
    );
    assert!(fs.mutations().is_empty());
}

#[test]
fn ルートそのものは複製できずポートを呼ばない() {
    let fs = sample();
    let service = FileOperationService::new(&fs);

    assert_eq!(
        service.duplicate(root(), &RelPath::root()),
        FileOpOutcome::NotAllowed {
            reason: NotAllowedReason::RootItself
        }
    );
    assert!(fs.calls().is_empty(), "{:?}", fs.calls());
}

#[test]
fn リンクでルートの外へ出る項目は複製しない() {
    let fs = sample().link("/x/app/out", "/x/outside");
    let service = FileOperationService::new(&fs);

    assert_eq!(
        service.duplicate(root(), &rel("out/secret.txt")),
        FileOpOutcome::NotAllowed {
            reason: NotAllowedReason::OutsideRoot
        }
    );
    assert!(fs.mutations().is_empty());
}

#[test]
fn シンボリックリンクはリンクそのものを写す() {
    let fs = sample().link("/x/app/src/to-docs", "/x/app/docs");
    let service = FileOperationService::new(&fs);

    assert_eq!(
        service.duplicate(root(), &rel("src/to-docs")),
        done("src/to-docs のコピー")
    );
    assert_eq!(
        copies(&fs),
        vec![(p("/x/app/src/to-docs"), p("/x/app/src/to-docs のコピー"))]
    );
}

#[test]
fn 写せない種類と見つからない項目は何も変えない() {
    let fs = sample().link("/x/app/src/broken", "/x/nowhere");
    let service = FileOperationService::new(&fs);

    match service.duplicate(root(), &rel("src/broken")) {
        FileOpOutcome::Failed { message } => {
            assert!(message.contains("コピーできない"), "{message}")
        }
        other => panic!("失敗を返す: {other:?}"),
    }
    assert_eq!(
        service.duplicate(root(), &rel("src/none.ts")),
        FileOpOutcome::NotFound
    );
    assert!(fs.mutations().is_empty());
}

#[test]
fn コピーの失敗は決まった文言にし_絶対パスを載せない() {
    let fs = sample().fail_on(
        Call::Copy(p("/x/app/src/a.ts"), p("/x/app/src/a のコピー.ts")),
        FsError::Io("/x/app/src/a.ts: denied".to_owned()),
    );
    let service = FileOperationService::new(&fs);

    match service.duplicate(root(), &rel("src/a.ts")) {
        FileOpOutcome::Failed { message } => assert!(!message.contains("/x/"), "{message}"),
        other => panic!("失敗を返す: {other:?}"),
    }
}
