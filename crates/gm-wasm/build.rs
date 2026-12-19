// Nhúng mã băm spec native của mnk/tictactoe để test WASM so khớp.
fn main() {
    println!("cargo:rerun-if-changed=../../games/mnk/spec.json");
    let spec = std::fs::read_to_string("../../games/mnk/spec.json").unwrap();
    let game = gm_core::Game::from_json(&spec, &gm_core::Variant::preset("tictactoe")).unwrap();
    println!("cargo:rustc-env=GM_WASM_TTT_HASH={}", game.spec_hash());
}
