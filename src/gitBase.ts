import * as vscode from 'vscode';

/** The parts of the built-in git extension's API (`vscode.git`, version 1) used here. */
interface GitRepository {
  state: { onDidChange: vscode.Event<void> };
  show(ref: string, path: string): Promise<string>;
}
interface GitAPI {
  state: 'uninitialized' | 'initialized';
  onDidChangeState: vscode.Event<'uninitialized' | 'initialized'>;
  onDidOpenRepository: vscode.Event<GitRepository>;
  getRepository(uri: vscode.Uri): GitRepository | null;
}

let api: Promise<GitAPI | undefined> | undefined;

function gitApi(): Promise<GitAPI | undefined> {
  api ??= (async () => {
    try {
      const ext = vscode.extensions.getExtension<any>('vscode.git');
      if (!ext) return undefined;
      const exports = ext.isActive ? ext.exports : await ext.activate();
      return exports?.getAPI?.(1) as GitAPI | undefined;
    } catch {
      return undefined; // git disabled or missing
    }
  })();
  return api;
}

/**
 * Follows the staged (index) version of a file, which is what VS Code's editor gutter compares
 * against: calls `onChange` with its text, or null when git has no version of it (not in a
 * repository, untracked). Re-reads whenever the repository's state changes (staging, commits,
 * checkouts…), and only reports actual changes.
 */
export class GitBaseWatcher implements vscode.Disposable {
  private subs: vscode.Disposable[] = [];
  private repo: GitRepository | null = null;
  /** The last value reported; undefined until the first. */
  private last: string | null | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private disposed = false;

  constructor(
    private uri: vscode.Uri,
    private onChange: (text: string | null) => void,
  ) {
    void this.start();
  }

  private async start() {
    const git = await gitApi();
    if (this.disposed) return;
    if (!git) return this.report(null);
    if (git.state !== 'initialized') {
      this.subs.push(git.onDidChangeState(() => this.attach(git)));
    }
    // Repositories are discovered after startup; the file's may show up later
    this.subs.push(git.onDidOpenRepository(() => this.attach(git)));
    this.attach(git);
  }

  private attach(git: GitAPI) {
    if (this.disposed || this.repo) return;
    const repo = git.state === 'initialized' ? git.getRepository(this.uri) : null;
    if (!repo) {
      if (git.state === 'initialized') this.report(null);
      return;
    }
    this.repo = repo;
    this.subs.push(repo.state.onDidChange(() => this.schedule()));
    void this.refresh();
  }

  private schedule() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.refresh(), 250);
  }

  private async refresh() {
    if (!this.repo || this.disposed) return;
    let text: string | null;
    try {
      // `:path` (an empty ref) is the index
      text = await this.repo.show('', this.uri.fsPath);
    } catch {
      text = null;
    }
    this.report(text);
  }

  private report(text: string | null) {
    if (this.disposed || text === this.last) return;
    this.last = text;
    this.onChange(text);
  }

  dispose() {
    this.disposed = true;
    clearTimeout(this.timer);
    this.subs.forEach((d) => d.dispose());
    this.subs = [];
  }
}
