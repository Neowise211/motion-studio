// App shell: fixed slots, each owned by one lane. Owner: lane A (integration).
import { ChatPanel } from '../chat/ChatPanel';
import { Inspector } from '../inspector/Inspector';
import { Library } from '../library/Library';
import { Preview } from '../player/Preview';
import { Timeline } from '../timeline/Timeline';

export function App() {
  return (
    <div className="app" data-testid="app">
      <header className="app-header">
        <strong>Motion Studio</strong>
      </header>
      <aside className="app-library">
        <Library />
      </aside>
      <main className="app-preview">
        <Preview />
      </main>
      <aside className="app-inspector">
        <Inspector />
      </aside>
      <aside className="app-chat">
        <ChatPanel />
      </aside>
      <section className="app-timeline">
        <Timeline />
      </section>
    </div>
  );
}
