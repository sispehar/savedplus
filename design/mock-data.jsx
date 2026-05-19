/* Mock data for SavedPlus prototype */

const SP_TAG_PALETTE = [
  { name: "emerald", color: "#0e7c66", bg: "#def0eb", ink: "#08493c", border: "#bfe0d6" },
  { name: "indigo",  color: "#4f46e5", bg: "#e7e5fb", ink: "#26239e", border: "#cdc9f5" },
  { name: "rose",    color: "#c1366e", bg: "#fce4ec", ink: "#7a1e44", border: "#f3c4d3" },
  { name: "amber",   color: "#b95620", bg: "#fbe6d2", ink: "#6f3210", border: "#f0cda3" },
  { name: "violet",  color: "#7c3aed", bg: "#efe5fc", ink: "#4c1d95", border: "#d8c4f5" },
  { name: "slate",   color: "#475569", bg: "#e7eaef", ink: "#1e293b", border: "#c9cfd8" },
  { name: "teal",    color: "#0e7490", bg: "#d6eef3", ink: "#073e4e", border: "#a8d8e3" },
  { name: "lime",    color: "#557a16", bg: "#e8f1cf", ink: "#324a08", border: "#cbdfa1" },
];

const SP_INITIAL_TAGS = [
  { id: "t-ai",      label: "AI & LLMs",     paletteIdx: 0 },
  { id: "t-react",   label: "React",         paletteIdx: 1 },
  { id: "t-sec",     label: "Security",      paletteIdx: 2 },
  { id: "t-devops",  label: "DevOps",        paletteIdx: 3 },
  { id: "t-career",  label: "Career",        paletteIdx: 4 },
  { id: "t-reading", label: "Reading list",  paletteIdx: 5 },
];

const SP_POSTS = [
  {
    id: "p-1",
    author: "Mitko Vasilev",
    role: "CTO",
    network: "2nd",
    time: "3h",
    avatar: { initials: "MV", grad: ["#4a5b6e", "#283442"] },
    body: `I just got my AI boomer moment. I asked my AI agent to install VNC for remote desktop.

It replied: "I'm sorry Mitko, I'm afraid I can't do that. Installing VNC would create a security risk on your system. Instead, may I suggest configuring SSH with X11 forwarding?"

I am now arguing with an LLM about my own threat model. We live in interesting times.`,
    thumbnail: { kind: "image", caption: "terminal screenshot" },
    tagIds: ["t-ai"],
    isRead: false,
  },
  {
    id: "p-2",
    author: "Martin Fowler",
    role: "Author of Refactoring, hosts martinfowler.com…",
    network: "3rd+",
    time: "2d",
    avatar: { initials: "MF", grad: ["#8a7e5e", "#5b5340"] },
    body: `When I need to feed an LLM a lot of context, I can write it myself, or I can get an LLM to interview me for it.

The interview approach is faster, more thorough, and surfaces assumptions I'd never write down on my own. It's a small workflow shift that meaningfully changes the quality of what comes back.`,
    tagIds: ["t-ai", "t-reading"],
    isRead: false,
  },
  {
    id: "p-3",
    author: "Splunk",
    role: "789K followers",
    isCompany: true,
    time: "3d",
    avatar: { initials: "SP", grad: ["#e6533f", "#a83020"] },
    body: `Stale data creates real risk. ⚠

Exposure Analytics in Splunk Enterprise Security gives security teams a live picture of which assets are exposed, which vulnerabilities are actively exploitable in their environment, and what to remediate first.`,
    thumbnail: { kind: "image", caption: "dashboard screenshot" },
    tagIds: ["t-sec"],
    isRead: true,
  },
  {
    id: "p-4",
    author: "Luis V.",
    role: "Sr. Network Security Engineer",
    network: "3rd+",
    time: "4d",
    avatar: { initials: "LV", grad: ["#6e6457", "#3f3a32"] },
    body: `During my daily morning reading came across this blog post from Ivan Pepelnjak. Worth the read if you've been wrestling with EVPN-VXLAN in the data center — Ivan's takes on multi-vendor interop are typically sharper than any vendor whitepaper.`,
    linkPreview: {
      title: "MUST READ: The Future of Everything is Lies, I Guess",
      site: "blog.ipspace.net",
    },
    tagIds: ["t-sec", "t-reading"],
    isRead: false,
  },
  {
    id: "p-5",
    author: "Dan Abramov",
    role: "Working on React",
    network: "3rd+",
    time: "5d",
    avatar: { initials: "DA", grad: ["#6db3e8", "#3a7bb8"] },
    body: `Server Components aren't trying to replace client components. They're trying to give you a way to put the right code on the right side of the network without having to maintain two parallel APIs.

If you've ever built a "BFF" layer just to call your DB from a React app, you already understand the problem.`,
    tagIds: ["t-react"],
    isRead: false,
  },
  {
    id: "p-6",
    author: "Sarah Drasner",
    role: "VP of Engineering",
    network: "2nd",
    time: "1w",
    avatar: { initials: "SD", grad: ["#b86db8", "#6a3a6a"] },
    body: `One of the underrated parts of being a senior engineer is knowing when not to refactor.

A junior sees a tangled function and rewrites it. A senior reads it three times, finds the one piece of weirdness that's actually a bug, fixes that, and leaves the rest alone.`,
    tagIds: ["t-career"],
    isRead: false,
  },
  {
    id: "p-7",
    author: "Stripe",
    role: "3.4M followers",
    isCompany: true,
    time: "1w",
    avatar: { initials: "St", grad: ["#635bff", "#3d36b0"] },
    body: `New: Adaptive Pricing automatically adjusts checkout currency and pricing for buyers based on their location. Available now in 150+ markets.

Built for businesses that want to stop building their own internationalization layer on top of Stripe.`,
    thumbnail: { kind: "image", caption: "product launch hero" },
    tagIds: [],
    isRead: true,
  },
  {
    id: "p-8",
    author: "Kelsey Hightower",
    role: "Minimalist",
    network: "3rd+",
    time: "1w",
    avatar: { initials: "KH", grad: ["#3a8a5b", "#1f5034"] },
    body: `Kubernetes is a platform for building platforms. If you're running it raw and wondering why your team is unhappy, that's the answer.

The good news: this also means you don't have to. There are better defaults available now than there were five years ago.`,
    tagIds: ["t-devops"],
    isRead: false,
  },
  {
    id: "p-9",
    author: "Vercel",
    role: "248K followers",
    isCompany: true,
    time: "2w",
    avatar: { initials: "V", grad: ["#1a1a1a", "#000000"] },
    body: `Next.js Conf 2026 is happening on October 23 in San Francisco — and streaming everywhere.

We'll be talking about the next iteration of the App Router, what we've learned from running Next.js for everyone from indie hackers to the world's largest e-commerce sites, and a few surprises.`,
    linkPreview: { title: "Next.js Conf 2026 — Registration", site: "nextjs.org/conf" },
    tagIds: ["t-react"],
    isRead: false,
  },
  {
    id: "p-10",
    author: "DHH",
    role: "Creator of Ruby on Rails, CTO at 37signals",
    network: "3rd+",
    time: "2w",
    avatar: { initials: "DH", grad: ["#cc1c1c", "#7a0e0e"] },
    body: `The web platform got really good while everyone was off chasing frameworks. Modern CSS, view transitions, native form validation — most of what we used to need a 200kb runtime for is now in the browser.`,
    tagIds: ["t-react"],
    isRead: true,
  },
  {
    id: "p-11",
    author: "Anu Atluru",
    role: "Substack: Working Theorys",
    network: "3rd+",
    time: "3w",
    avatar: { initials: "AA", grad: ["#d97f50", "#9c5028"] },
    body: `Taste is downstream of attention. You develop taste by spending time with things — deliberate, curious time — not by reading takes about them.

The shortcut everyone wants doesn't exist. The long way is the only way.`,
    tagIds: ["t-career", "t-reading"],
    isRead: false,
  },
  {
    id: "p-12",
    author: "GitHub",
    role: "5.2M followers",
    isCompany: true,
    time: "3w",
    avatar: { initials: "GH", grad: ["#24292e", "#0d1117"] },
    body: `Copilot Workspace is now generally available. Describe the change you want, review a multi-file plan before any code is written, then run the agent end-to-end with you in the loop at each step.`,
    thumbnail: { kind: "image", caption: "feature illustration" },
    tagIds: ["t-ai", "t-devops"],
    isRead: true,
  },
];

const SP_NEUTRAL_PALETTE = SP_TAG_PALETTE[5]; // slate

function spGetPalette(tag, mode) {
  if (mode === "neutral") return SP_NEUTRAL_PALETTE;
  return SP_TAG_PALETTE[(tag?.paletteIdx ?? 0) % SP_TAG_PALETTE.length];
}

window.SP_TAG_PALETTE = SP_TAG_PALETTE;
window.SP_NEUTRAL_PALETTE = SP_NEUTRAL_PALETTE;
window.spGetPalette = spGetPalette;
window.SP_INITIAL_TAGS = SP_INITIAL_TAGS;
window.SP_POSTS = SP_POSTS;
