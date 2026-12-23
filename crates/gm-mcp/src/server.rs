//! The MCP tool surface (rmcp), a thin wrapper over [`Engine`].

use std::sync::{Arc, Mutex, MutexGuard};

use rmcp::handler::server::router::tool::ToolRouter;
use rmcp::handler::server::wrapper::Parameters;
use rmcp::model::{Implementation, ServerCapabilities, ServerConfig};
use rmcp::{Json, ServerHandler, tool, tool_handler, tool_router};

use crate::analyze::{AnalyzeInput, AnalyzeOutput};
use crate::engine::{
    Engine, ExplainInput, ExplainOutput, GameIdInput, GameView, LegalMovesOutput, ListGamesOutput,
    LoadVariantInput, NewGameInput, PlayInput, RecordOutput, SuggestInput, SuggestOutput,
    VariantOutput,
};

const INSTRUCTIONS: &str = "Game Master: play board games (caro/tic-tac-toe, ludo) with exact rules. \
Workflow: list_games -> new_game -> repeat { legal_moves or get_state, play } until `terminal` is true -> get_record. \
You control every seat; `to_move` says whose turn it is. Moves are JSON objects like \
{\"action\":\"place\",\"args\":{\"cell\":4}} or {\"action\":\"roll\"}; always copy one from `legal_moves`. \
Dice are rolled automatically after a move and reported in `chance`. suggest_move asks a bot for advice. \
For a variant, call load_variant and pass its variant_id to new_game. explain_rules returns the exact rule \
clauses (in Vietnamese); answer rule questions from them. analyze_variant checks whether a variant \
works and how balanced it is by simulating seeded bot games.";

/// MCP server holding all games of this process.
#[derive(Clone)]
pub struct GmServer {
    engine: Arc<Mutex<Engine>>,
    tool_router: ToolRouter<Self>,
}

impl Default for GmServer {
    fn default() -> Self {
        Self::new()
    }
}

impl GmServer {
    pub fn new() -> GmServer {
        GmServer {
            engine: Arc::new(Mutex::new(Engine::new())),
            tool_router: Self::tool_router(),
        }
    }

    fn engine(&self) -> MutexGuard<'_, Engine> {
        self.engine.lock().unwrap_or_else(|e| e.into_inner())
    }
}

#[tool_router]
impl GmServer {
    #[tool(
        description = "List available games with ids, player counts, parameters and presets. Call first. Example: no arguments."
    )]
    fn list_games(&self) -> Result<Json<ListGamesOutput>, String> {
        self.engine().list_games().map(Json)
    }

    #[tool(
        description = "Load a variant: preset/params of a game, or a structural diff on its rules. Checks it and returns variant_id (for new_game and explain_rules), spec_hash and a short description. Example: {\"game\":\"mnk\",\"params\":{\"m\":6,\"n\":7,\"k\":4}} or {\"diff\":{\"diff_version\":\"0\",\"id\":\"mnk-misere\",\"name\":\"Misere\",\"base\":\"mnk\",\"ops\":[{\"op\":\"replace\",\"path\":\"/termination/rules/0/outcome\",\"value\":{\"winner\":\"current\"}}]}}."
    )]
    fn load_variant(
        &self,
        Parameters(input): Parameters<LoadVariantInput>,
    ) -> Result<Json<VariantOutput>, String> {
        self.engine().load_variant(input).map(Json)
    }

    #[tool(
        description = "Look up the rules of a game or loaded variant: clauses generated from the spec (Vietnamese), filtered by topic (overview, setup, turn, actions, chance, end, changes), action id and/or keywords. Example: {\"game\":\"ludo\",\"action\":\"enter\"} or {\"variant_id\":\"v-0123456789abcdef\",\"query\":\"thắng\"}."
    )]
    fn explain_rules(
        &self,
        Parameters(input): Parameters<ExplainInput>,
    ) -> Result<Json<ExplainOutput>, String> {
        self.engine().explain_rules(input).map(Json)
    }

    #[tool(
        description = "Analyse a game or variant: validity, size and a seeded balance report (first-player advantage, length, skill vs luck, termination). Same input, same output. Takes seconds, up to minutes on expensive games; the number of games is reduced to fit a work budget. Example: {\"game\":\"mnk\",\"preset\":\"tictactoe\",\"seed\":1} or {\"variant_id\":\"v-0123456789abcdef\",\"games\":500}."
    )]
    async fn analyze_variant(
        &self,
        Parameters(input): Parameters<AnalyzeInput>,
    ) -> Result<Json<AnalyzeOutput>, String> {
        let job = self.engine().analysis(input)?;
        // Off the async thread and without the session lock: the server stays responsive.
        tokio::task::spawn_blocking(move || job.run())
            .await
            .map(Json)
            .map_err(|e| format!("analysis failed: {e}"))
    }

    #[tool(
        description = "Start a new game and return its game_id, readable state, to_move and legal_moves. Several games can run at once. Example: {\"game\":\"mnk\",\"preset\":\"tictactoe\",\"players\":2,\"seed\":1}."
    )]
    fn new_game(
        &self,
        Parameters(input): Parameters<NewGameInput>,
    ) -> Result<Json<GameView>, String> {
        self.engine().new_game(input).map(Json)
    }

    #[tool(
        description = "List the moves the seat to move may play now. Example: {\"game_id\":\"g1\"}. A move looks like {\"action\":\"place\",\"args\":{\"cell\":4}}."
    )]
    fn legal_moves(
        &self,
        Parameters(input): Parameters<GameIdInput>,
    ) -> Result<Json<LegalMovesOutput>, String> {
        self.engine().legal_moves(&input.game_id).map(Json)
    }

    #[tool(
        description = "Play one move for the seat to move; dice are rolled automatically and reported in `chance`. Returns the new state and legal_moves. Illegal moves are rejected with the list of legal ones. Example: {\"game_id\":\"g1\",\"move\":{\"action\":\"place\",\"args\":{\"cell\":4}}}."
    )]
    fn play(&self, Parameters(input): Parameters<PlayInput>) -> Result<Json<GameView>, String> {
        self.engine().play(input).map(Json)
    }

    #[tool(
        description = "Ask a bot for a move for the seat to move, with MCTS statistics (visits, value 0..1). Does not change the game; pass the result to play. Example: {\"game_id\":\"g1\",\"level\":\"medium\"}; levels: random, easy, medium (default), hard."
    )]
    fn suggest_move(
        &self,
        Parameters(input): Parameters<SuggestInput>,
    ) -> Result<Json<SuggestOutput>, String> {
        self.engine().suggest_move(input).map(Json)
    }

    #[tool(
        description = "Get the current state as readable text (board grid or piece positions) plus machine-readable JSON. Example: {\"game_id\":\"g1\"}."
    )]
    fn get_state(
        &self,
        Parameters(input): Parameters<GameIdInput>,
    ) -> Result<Json<GameView>, String> {
        self.engine().get_state(&input.game_id).map(Json)
    }

    #[tool(
        description = "Get the GameRecord of a finished game (seed, moves incl. dice, result) to replay or upload. Fails while the game is running. Example: {\"game_id\":\"g1\"}."
    )]
    fn get_record(
        &self,
        Parameters(input): Parameters<GameIdInput>,
    ) -> Result<Json<RecordOutput>, String> {
        self.engine().get_record(&input.game_id).map(Json)
    }
}

#[tool_handler(router = self.tool_router)]
impl ServerHandler for GmServer {
    fn get_info(&self) -> ServerConfig {
        ServerConfig::new(ServerCapabilities::builder().enable_tools().build())
            .with_server_info(Implementation::new("gm-mcp", env!("CARGO_PKG_VERSION")))
            .with_instructions(INSTRUCTIONS)
    }
}
