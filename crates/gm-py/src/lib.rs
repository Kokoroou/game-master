//! Binding Python mỏng quanh `gm-core` và `gm-bot`: không có logic luật riêng.
//!
//! Lớp PyO3 (`python`) chỉ biên dịch khi bật feature `python` (maturin tự bật). Không bật thì crate là
//! Rust thuần, nên `cargo test --workspace` chạy được trên máy không có Python.

pub mod observation;

#[cfg(feature = "python")]
mod python;
