/**
 * The shell's chrome, rendered while IndexedDB hydrates.
 *
 * Reading the whole index costs a round trip plus deserialization of every stored body.
 * For a returning user we've already taken over LinkedIn's column by this point, so
 * rendering nothing would leave a blank slab where their posts are about to appear.
 * Structure and spacing match the real shell so nothing jumps when the data lands.
 */

const MAX_SKELETON_ROWS = 6

export function ShellSkeleton({ rows }: { rows: number }) {
  const count = Math.max(2, Math.min(MAX_SKELETON_ROWS, rows || MAX_SKELETON_ROWS))
  return (
    <div className="sp-shell sp-shell-skeleton" aria-busy="true" data-sp-skeleton="">
      <div className="col-side">
        <div className="tags-panel">
          <div className="tags-panel-hd">
            <span className="tags-panel-hd-title">Tags</span>
          </div>
          <div className="tags-list">
            <div className="sk-line" style={{ width: '70%' }} />
            <div className="sk-line" style={{ width: '55%' }} />
            <div className="sk-line" style={{ width: '62%' }} />
          </div>
        </div>
      </div>

      <div className="col-center">
        <div className="center-card">
          <div className="posts-header">
            <h1 className="posts-title">Saved Posts</h1>
          </div>
          <div className="posts-list">
            {Array.from({ length: count }, (_, i) => (
              <article className="post sk-post" key={i}>
                <div className="post-row">
                  <div className="sk-avatar" />
                  <div className="post-meta" style={{ flex: 1 }}>
                    <div className="sk-line" style={{ width: '38%' }} />
                    <div className="sk-line" style={{ width: '54%', height: 10 }} />
                  </div>
                </div>
                <div className="sk-line" style={{ width: '96%' }} />
                <div className="sk-line" style={{ width: '88%' }} />
                <div className="sk-line" style={{ width: '61%' }} />
              </article>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
