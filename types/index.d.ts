declare module 'claude-code' {
  interface PluginState {
    'agent-tree': {
      /** By agent id: what its row shows that moves without the engine saying so. A change redraws that row alone. */
      row: StateFamily<string>
    }
  }
}
