// A virtual pointer that shows the AI filling in settings. Purely visual: absolutely positioned
// inside the workspace, pointer-events none, aria-hidden; it never touches the real mouse.

export type CursorState = { x: number; y: number; visible: boolean; duration: number; clicking: boolean };

export function GhostCursor({ state }: { state: CursorState }) {
  return (
    <div
      className="ghost-cursor"
      aria-hidden="true"
      data-click={state.clicking}
      style={{
        transform: `translate(${state.x}px, ${state.y}px)`,
        opacity: state.visible ? 1 : 0,
        transition: `transform ${state.duration}ms cubic-bezier(0.22, 1, 0.36, 1), opacity 0.3s ease`,
      }}
    >
      <span className="halo" />
      <svg width="18" height="22" viewBox="0 0 18 22" className="relative drop-shadow-[0_1px_2px_rgba(17,17,20,0.25)]">
        <path d="M1.5 1.5v16.2l4.3-4.1 2.9 6.6 2.7-1.2-2.9-6.5 6.1-.2L1.5 1.5z" fill="#111114" stroke="#fff" strokeWidth="1.5" strokeLinejoin="round" />
      </svg>
    </div>
  );
}
