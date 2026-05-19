/* Page chrome: generic top nav + side rail
   Intentionally NOT branded — placeholder for the real page chrome.
   The extension overlays the center column. */

function ChromeNav() {
  const items = [
    { icon: "home",      label: "Home" },
    { icon: "users",     label: "Network" },
    { icon: "briefcase", label: "Jobs" },
    { icon: "chat",      label: "Messaging" },
    { icon: "bell",      label: "Notifications" },
  ];
  return (
    <div className="chrome">
      <div className="chrome-inner">
        <div className="chrome-logo">in</div>
        <div className="chrome-search-wrap">
          <SPIcon name="search" size={14} />
          <input className="chrome-search" placeholder="Search" disabled />
        </div>
        <div className="chrome-nav">
          {items.map((it) => (
            <div key={it.label} className={"chrome-nav-item" + (it.label === "Home" ? "" : "")}>
              <SPIcon name={it.icon} size={20} stroke={1.6} />
              <span>{it.label}</span>
            </div>
          ))}
          <div className="chrome-nav-item">
            <div className="chrome-avatar" />
            <span style={{ display: "flex", alignItems: "center", gap: 2 }}>
              Me <SPIcon name="chevron-down" size={10} />
            </span>
          </div>
          <div className="chrome-divider" />
          <div className="chrome-extension-pill" title="SavedPlus extension is active">
            <span>SavedPlus active</span>
          </div>
        </div>
      </div>
    </div>
  );
}

/* My items rail (LinkedIn-style nav placeholder — original styling) */
function MyItemsCard() {
  return (
    <div className="card">
      <div className="card-hd">
        <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <SPIcon name="bookmark" size={12} />
          My items
        </span>
      </div>
      <div className="nav-list">
        <div className="nav-list-item">
          <span>My learning</span>
          <span className="count">3</span>
        </div>
        <div className="nav-list-item active">
          <span>Saved posts &amp; articles</span>
          <span className="count">12</span>
        </div>
        <div className="nav-list-item">
          <span>Following</span>
          <span className="count">84</span>
        </div>
        <div className="nav-list-item">
          <span>Groups</span>
          <span className="count">6</span>
        </div>
      </div>
    </div>
  );
}

/* Right rail — Ad (preserved, this is LinkedIn's revenue), plus footer-ish stuff */
function RightRailAd() {
  return (
    <>
      <div className="ad-card">
        <div className="ad-card-brand">
          <SPIcon name="briefcase" size={12} />
          <span>Acme Cloud</span>
        </div>
        <div className="ad-card-headline">
          Cut your data-platform bill in half this quarter.
        </div>
        <div className="ad-card-cta">
          Learn more
          <SPIcon name="chevron-right" size={10} stroke={2.5} />
        </div>
        <div className="ad-card-img" />
      </div>
      <div className="ad-disclaimer">
        Ad shown by the host page · preserved by SavedPlus
      </div>
    </>
  );
}

window.ChromeNav = ChromeNav;
window.MyItemsCard = MyItemsCard;
window.RightRailAd = RightRailAd;
