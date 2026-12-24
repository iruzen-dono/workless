/**
 * Every dashboard navigation remounts this template: the page rises 4px and
 * fades in 180 ms (`.page-enter` in globals.css — CSS only, so the text never
 * waits for hydration). The shell — rail, masthead — stays put; only the page
 * moves. Reduced motion lands straight on the final frame.
 */
export default function DashboardTemplate({ children }: { children: React.ReactNode }) {
  return <div className="page-enter">{children}</div>;
}
