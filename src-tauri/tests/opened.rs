//! Tests of `src/opened.rs`: which files the system's arguments ask to open, the queue that
//! hands them out once, and reading them, with the kind and path of each error.

use std::ffi::OsString;
use std::fs;
use std::path::{Path, PathBuf};

use mockup_director_lib::error::ErrorKind;
use mockup_director_lib::opened::{
    is_project_path, project_paths, read_all, read_opened, OpenedFiles,
};

#[test]
fn recognizes_the_project_extension_in_any_case() {
    assert!(is_project_path(Path::new("C:/Work/Box.mdproj")));
    assert!(is_project_path(Path::new("/home/ania/Box.MDPROJ")));
    assert!(!is_project_path(Path::new("/home/ania/Box.mockup")));
    assert!(!is_project_path(Path::new("/home/ania/mdproj")));
    assert!(!is_project_path(Path::new("/home/ania/cover.png")));
}

#[test]
fn takes_only_project_files_from_the_arguments() {
    let base = std::env::temp_dir();
    let args = ["--flag", "Box.mdproj", "cover.png", "Book.mdproj"].map(String::from);
    assert_eq!(
        project_paths(args, &base),
        vec![base.join("Box.mdproj"), base.join("Book.mdproj")]
    );
}

#[test]
fn resolves_relative_paths_against_the_working_directory() {
    let base = std::env::temp_dir().join("work");
    let args = ["Box.mdproj", "books/Book.mdproj", "../Cover.mdproj"].map(String::from);
    assert_eq!(
        project_paths(args, &base),
        vec![
            base.join("Box.mdproj"),
            base.join("books").join("Book.mdproj"),
            base.join("..").join("Cover.mdproj"),
        ]
    );
}

#[test]
fn keeps_absolute_paths() {
    // An absolute path on every platform (it starts with a drive on Windows, with / elsewhere).
    let elsewhere = std::env::temp_dir().join("projects").join("Box.mdproj");
    assert!(elsewhere.is_absolute());
    let base = std::env::temp_dir().join("work");
    assert_eq!(
        project_paths([elsewhere.to_string_lossy().into_owned()], &base),
        vec![elsewhere]
    );
}

#[test]
fn keeps_arguments_that_are_not_valid_unicode() {
    // "Caf\u{e9}.mdproj" in Latin-1 on Unix; a lone UTF-16 surrogate in the name on Windows.
    #[cfg(unix)]
    let name = {
        use std::os::unix::ffi::OsStringExt;
        OsString::from_vec(b"Caf\xe9.mdproj".to_vec())
    };
    #[cfg(windows)]
    let name = {
        use std::os::windows::ffi::OsStringExt;
        let wide: Vec<u16> = [0xD800]
            .into_iter()
            .chain(".mdproj".encode_utf16())
            .collect();
        OsString::from_wide(&wide)
    };
    assert!(name.to_str().is_none());
    let base = std::env::temp_dir();
    let args = [OsString::from("--flag"), name.clone()];
    assert_eq!(project_paths(args, &base), vec![base.join(name)]);
}

#[test]
fn hands_queued_files_out_once() {
    let queue = OpenedFiles::default();
    queue.push(vec![PathBuf::from("a.mdproj")]);
    queue.push(vec![PathBuf::from("b.mdproj")]);
    assert_eq!(
        queue.take(),
        vec![PathBuf::from("a.mdproj"), PathBuf::from("b.mdproj")]
    );
    assert_eq!(queue.take(), [] as [PathBuf; 0]);
}

#[test]
fn reads_a_project_file_and_reports_a_missing_one() {
    let dir = std::env::temp_dir().join(format!(
        "mockup-director-test-opened-{}",
        std::process::id()
    ));
    fs::create_dir_all(&dir).unwrap();
    let path = dir.join("Box.mdproj");
    fs::write(&path, r#"{"app":"mockup-director"}"#).unwrap();

    let file = read_opened(&path).unwrap();
    assert_eq!(file.name, "Box.mdproj");
    assert_eq!(file.path.as_deref(), path.to_str());
    assert_eq!(file.contents, r#"{"app":"mockup-director"}"#);

    let missing = dir.join("Missing.mdproj");
    let error = read_opened(&missing).unwrap_err();
    assert_eq!(error.kind, ErrorKind::NotFound);
    assert_eq!(error.path, missing.to_string_lossy());
    assert!(error.detail.is_some());
    let _ = fs::remove_dir_all(&dir);
}

// macOS file systems refuse names that are not valid Unicode.
#[cfg(any(target_os = "linux", windows))]
#[test]
fn reads_a_file_whose_path_is_not_valid_unicode_without_its_path() {
    // "Caf\u{e9}.mdproj" in Latin-1 on Linux; a lone UTF-16 surrogate in the name on Windows.
    #[cfg(unix)]
    let name = {
        use std::os::unix::ffi::OsStringExt;
        OsString::from_vec(b"Caf\xe9.mdproj".to_vec())
    };
    #[cfg(windows)]
    let name = {
        use std::os::windows::ffi::OsStringExt;
        let wide: Vec<u16> = [0xD800]
            .into_iter()
            .chain(".mdproj".encode_utf16())
            .collect();
        OsString::from_wide(&wide)
    };
    let dir = std::env::temp_dir().join(format!(
        "mockup-director-test-opened-unicode-{}",
        std::process::id()
    ));
    fs::create_dir_all(&dir).unwrap();
    let path = dir.join(name);
    fs::write(&path, "{}").unwrap();

    let file = read_opened(&path).unwrap();
    assert_eq!(file.path, None);
    assert_eq!(file.contents, "{}");
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn reports_a_file_that_is_not_text() {
    let dir = std::env::temp_dir().join(format!(
        "mockup-director-test-opened-binary-{}",
        std::process::id()
    ));
    fs::create_dir_all(&dir).unwrap();
    let path = dir.join("Box.mdproj");
    fs::write(&path, [0x89, b'P', b'N', b'G', 0xff]).unwrap();

    let error = read_opened(&path).unwrap_err();
    assert_eq!(error.kind, ErrorKind::NotText);
    assert_eq!(error.path, path.to_string_lossy());
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn reads_every_queued_path_and_reports_each_failure() {
    let dir = std::env::temp_dir().join(format!(
        "mockup-director-test-opened-all-{}",
        std::process::id()
    ));
    fs::create_dir_all(dir.join("Folder.mdproj")).unwrap();
    fs::write(dir.join("A.mdproj"), "{}").unwrap();
    fs::write(dir.join("B.mdproj"), "[]").unwrap();

    let batch = read_all(vec![
        dir.join("Missing.mdproj"),
        dir.join("A.mdproj"),
        dir.join("Folder.mdproj"),
        dir.join("B.mdproj"),
    ]);
    let names: Vec<&str> = batch.files.iter().map(|f| f.name.as_str()).collect();
    assert_eq!(names, ["A.mdproj", "B.mdproj"]);
    let errors: Vec<_> = batch
        .errors
        .iter()
        .map(|e| (e.kind, e.path.clone()))
        .collect();
    assert_eq!(
        errors,
        [
            (
                ErrorKind::NotFound,
                dir.join("Missing.mdproj").to_string_lossy().into_owned()
            ),
            (
                ErrorKind::NotAFile,
                dir.join("Folder.mdproj").to_string_lossy().into_owned()
            ),
        ]
    );
    let _ = fs::remove_dir_all(&dir);
}
