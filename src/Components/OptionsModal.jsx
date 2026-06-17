import React, { useState } from 'react';
import { ucfirst, urlize } from '../util.js';
import * as palettes from '../colours.js';
import { suggestFeedColour } from '../colours.js';
import editions from '../data/editions.json';
import { discoverFeeds } from '../sources/discoverFeeds.js';
import { getFeed } from '../sources/CustomRSS.js';

/**
 * @typedef CustomFeed
 * @prop {string} id
 * @prop {string} name
 * @prop {string} url
 * @prop {string} colour
 */

/**
 * @typedef CustomBoard
 * @prop {string} id   - edition-namespaced id, e.g. "custom:my-tech"
 * @prop {string} name
 * @prop {CustomFeed[]} feeds
 */

/**
 *
 * @param {object} props
 * @param {string[]} props.selectedEditions
 * @param {"tree"|"tree_mixed"|"grid"} props.mode
 * @param {"time"|"source_count"|"sources"|"position"} props.weightingMode
 * @param {boolean} props.showGradient
 * @param {boolean} props.headerTop
 * @param {number} props.itemsPerCategory
 * @param {boolean} props.newTab
 * @param {boolean} props.enableSourcesModal
 * @param {string} props.selectedPalette
 * @param {CustomBoard[]} [props.customBoards]
 * @param {string} [props.feedProxyBase]
 * @param {() => void} props.onClose
 * @param {(ed: string[]) => void} props.onEditionChange
 * @param {(state: any) => void} props.setSavedState
 * @param {string} [props.donationLink]
 * @returns
 */
export function OptionsModal({
  selectedEditions,
  mode,
  weightingMode,
  showGradient,
  headerTop,
  itemsPerCategory,
  newTab,
  enableSourcesModal,
  selectedPalette,
  customBoards = [],
  feedProxyBase = "",
  onClose,
  onEditionChange,
  setSavedState,
  donationLink,
}) {
  const [tab, setTab] = useState(/** @type {"feeds"|"display"|"advanced"} */("feeds"));

  const tabs = [
    { id: "feeds", label: "📡 My Feeds" },
    { id: "display", label: "Display" },
    { id: "advanced", label: "Advanced" },
  ];

  /** Arrow-key navigation across the tablist. */
  function onTabKeyDown(e) {
    const i = tabs.findIndex(t => t.id === tab);
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      const next = (i + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length;
      setTab(tabs[next].id);
    }
  }

  /**
   * @param {import('react').FormEvent<HTMLSelectElement>} e
   */
  function handleEditionChange(e) {
    const { options } = e.currentTarget;

    const selectedEditions = Array.from(options).filter(o => o.selected).map(o => o.value);

    onEditionChange(selectedEditions);
  }

  return (
    <div className="App-shade" onClick={onClose}>
      <div className="App-modal App-Options" onClick={e => e.stopPropagation()}>
        <h1>Options</h1>
        <div className="App-tabs" role="tablist" aria-label="Options sections" onKeyDown={onTabKeyDown}>
          {tabs.map(t => (
            <button
              key={t.id}
              role="tab"
              id={`tab-${t.id}`}
              aria-selected={tab === t.id}
              aria-controls={`tabpanel-${t.id}`}
              tabIndex={tab === t.id ? 0 : -1}
              className={"App-tab" + (tab === t.id ? " App-tab--active" : "")}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="App-modalbody" role="tabpanel" id={`tabpanel-${tab}`} aria-labelledby={`tab-${tab}`}>
          {tab === "feeds" &&
            <BoardManager
              customBoards={customBoards}
              feedProxyBase={feedProxyBase}
              selectedEditions={selectedEditions}
              setSavedState={setSavedState}
              onClose={onClose}
            />
          }

          {tab === "display" && <>
            <div className="App-formgroup">
              <label htmlFor="sel-editions">
                Show
              </label>
              <div style={{ flex: 1 }}>
                <select
                  id="sel-editions"
                  multiple
                  onChange={handleEditionChange}
                  value={selectedEditions}
                  style={{ width: "100%" }}
                >
                  {customBoards.length > 0 &&
                    <optgroup label="My Boards">
                      {customBoards.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
                    </optgroup>
                  }
                  <optgroup label="Google News">
                    {editions.map(ed => <option key={ed.value} value={ed.value}>{ed.name}</option>)}
                  </optgroup>
                </select>
                <p className="App-field-hint">Hold ⌘/Ctrl to show several at once. Your boards live in the <strong>My Feeds</strong> tab.</p>
              </div>
            </div>
            <div className="App-formgroup">
              <label htmlFor="sel-layout-mode">
                Layout Mode
              </label>
              <select id="sel-layout-mode" value={mode} onChange={e => setSavedState({ mode: e.target.value })}>
                <option value="tree">Tree Map</option>
                <option value="tree_mixed">Tree Map (combined)</option>
                <option value="grid">Grid</option>
              </select>
            </div>
            <div className="App-formgroup">
              <label htmlFor="sel-weighting-mode">
                Headline size
              </label>
              <select id="sel-weighting-mode" value={weightingMode} onChange={e => setSavedState({ weightingMode: e.target.value })}>
                <option value="time">Time based</option>
                {/* <option value="sourceCount">By source count alone</option> */}
                <option value="sources">By source count and Google News position</option>
                <option value="position">By Google News position</option>
              </select>
            </div>
            <div className="App-formgroup">
              <label>
                Palette
              </label>
              <PaletteSelect selectedPalette={selectedPalette} setPalette={(name) => setSavedState({ palette: name })} />
            </div>
            <div className="App-formgroup">
              <label>
                Square Style
              </label>
              <div>
                <label htmlFor="chk-style-flat" style={{ marginBottom: 8 }}>
                  <input id="chk-style-flat" name="chk-style" type="radio" checked={!showGradient} onChange={e => setSavedState({ showGradient: !e.target.checked })} />
                  Flat
                </label>
                <label htmlFor="chk-style-gradient" style={{ marginBottom: 8 }}>
                  <input id="chk-style-gradient" name="chk-style" type="radio" checked={showGradient} onChange={e => setSavedState({ showGradient: e.target.checked })} />
                  Gradient
                </label>
              </div>
            </div>
            <div className="App-formgroup">
              <label htmlFor="num-per-cat">
                Items per category
              </label>
              <div>
                <input id="num-per-cat" type="number" min={0} value={itemsPerCategory} onChange={e => setSavedState({ itemsPerCategory: e.target.value })} />
                <p className="App-field-hint">Max is about 70 for most editions.</p>
              </div>
            </div>
          </>}

          {tab === "advanced" && <>
            <div className="App-formgroup">
              <label htmlFor="chk-top-header">
                Controls on Top
              </label>
              <input id="chk-top-header" type="checkbox" checked={headerTop} onChange={e => setSavedState({ headerTop: e.target.checked })} />
            </div>
            <div className="App-formgroup">
              <label htmlFor="chk-new-tab">
                Open links in new tab
              </label>
              <input id="chk-new-tab" type="checkbox" checked={newTab} onChange={e => setSavedState({ newTab: e.target.checked })} />
            </div>
            <div className="App-formgroup">
              <label htmlFor="chk-sources-modal">
                Show sources before following link
              </label>
              <input id="chk-sources-modal" type="checkbox" checked={enableSourcesModal} onChange={e => setSavedState({ enableSourcesModal: e.target.checked })} />
            </div>
          </>}
        </div>
        <div style={{ display: "flex", justifyContent: "end" }}>
          {
            donationLink && <DonationLink link={donationLink} />
          }
          <p style={{ textAlign: "right", marginBottom: 0 }}>
            <button onClick={onClose}>Dismiss</button>
          </p>
        </div>
      </div>
    </div>
  );
}

function PaletteSelect({ selectedPalette, setPalette }) {
  return Object.entries(palettes).map(([name, palette]) => {
    if (name === "default")
      return null;

    return (
      <div
        key={name}
        className="App-palette"
        style={{ outlineColor: name === selectedPalette ? "#FFF" : void 0 }}
        onClick={() => setPalette(name)}
      >
        {Object.entries(palette).map(([cat, colour]) => (
          <div
            key={cat}
            className="App-swatch"
            style={{ backgroundColor: colour }}
            title={ucfirst(cat)} />
        ))}
      </div>
    );
  });
}

/* ------------------------- Custom feeds / boards ------------------------- */

/** Strip the scheme (and trailing slash) so discovered feeds are easy to tell apart. */
function prettyFeedUrl(url) {
  return String(url).replace(/^https?:\/\//, "").replace(/\/$/, "");
}

/** Make a unique value from a base, given a set of taken values. */
function uniqueId(base, taken) {
  let id = base || "item";
  let n = 2;
  while (taken.has(id)) {
    id = `${base}-${n++}`;
  }
  return id;
}

/**
 * Feed & board manager. Lets the user create boards, then add feeds to a board
 * by pasting a site address (auto-discovered) or a raw feed URL.
 *
 * @param {object} props
 * @param {CustomBoard[]} props.customBoards
 * @param {string} props.feedProxyBase
 * @param {string[]} props.selectedEditions
 * @param {(state: any) => void} props.setSavedState
 * @param {() => void} props.onClose
 */
function BoardManager({ customBoards, feedProxyBase, selectedEditions, setSavedState, onClose }) {
  const [activeBoardId, setActiveBoardId] = useState(customBoards[0]?.id || "");
  const [newBoardName, setNewBoardName] = useState("");
  const [addInput, setAddInput] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [picker, setPicker] = useState(/** @type {null | {url:string,title:string,type:string}[]} */(null));
  const [feedStatus, setFeedStatus] = useState(/** @type {{[id:string]: string}} */({}));

  const proxyBase = feedProxyBase || undefined;
  const activeBoard = customBoards.find(b => b.id === activeBoardId) || customBoards[0] || null;

  /** Persist a new customBoards array. */
  function commit(boards) {
    setSavedState({ customBoards: boards });
  }

  function addBoard() {
    const name = newBoardName.trim();
    if (!name) return;
    const taken = new Set(customBoards.map(b => b.id));
    const id = uniqueId("custom:" + urlize(name), taken);
    const board = { id, name, feeds: [] };
    commit([...customBoards, board]);
    setActiveBoardId(id);
    setNewBoardName("");
    setStatus("");
  }

  function renameBoard(name) {
    commit(customBoards.map(b => b.id === activeBoard.id ? { ...b, name } : b));
  }

  function deleteBoard() {
    if (!activeBoard) return;
    const remaining = customBoards.filter(b => b.id !== activeBoard.id);
    const remainingEditions = selectedEditions.filter(id => id !== activeBoard.id);
    setSavedState({
      customBoards: remaining,
      selectedEditions: remainingEditions.length ? remainingEditions : ["GB_en"],
    });
    setActiveBoardId(remaining[0]?.id || "");
  }

  /** Insert a discovered/typed feed into the active board. */
  function addFeedToBoard(feed) {
    const board = activeBoard;
    const taken = new Set(board.feeds.map(f => f.id));
    const name = feed.title || feed.name || feed.url;
    const id = uniqueId(urlize(name) || "feed", taken);
    const colour = suggestFeedColour(board.feeds.length);
    const newFeed = { id, name, url: feed.url, colour };
    updateBoard({ ...board, feeds: [...board.feeds, newFeed] });
    return newFeed;
  }

  function updateBoard(board) {
    commit(customBoards.map(b => b.id === board.id ? board : b));
  }

  function updateFeed(feedId, patch) {
    updateBoard({
      ...activeBoard,
      feeds: activeBoard.feeds.map(f => f.id === feedId ? { ...f, ...patch } : f),
    });
  }

  function removeFeed(feedId) {
    updateBoard({ ...activeBoard, feeds: activeBoard.feeds.filter(f => f.id !== feedId) });
  }

  function moveFeed(index, delta) {
    const feeds = [...activeBoard.feeds];
    const j = index + delta;
    if (j < 0 || j >= feeds.length) return;
    [feeds[index], feeds[j]] = [feeds[j], feeds[index]];
    updateBoard({ ...activeBoard, feeds });
  }

  async function handleAdd() {
    if (!activeBoard) {
      setStatus("Create a board first.");
      return;
    }
    const input = addInput.trim();
    if (!input) return;

    setBusy(true);
    setPicker(null);
    setStatus("Looking for a feed…");

    try {
      const result = await discoverFeeds(input, proxyBase);
      if (result.feeds.length === 1) {
        const feed = addFeedToBoard(result.feeds[0]);
        setStatus(`Added: ${feed.name}`);
        setAddInput("");
      } else if (result.feeds.length > 1) {
        setPicker(result.feeds);
        setStatus(`Found ${result.feeds.length} feeds — choose one:`);
      } else {
        setStatus(result.message || "No feed found — paste the RSS URL directly.");
      }
    } catch (e) {
      setStatus("Error: " + (e.message || String(e)));
    } finally {
      setBusy(false);
    }
  }

  /** Switch the treemap to show only this board, then close the modal. */
  function viewBoard() {
    if (!activeBoard) return;
    setSavedState({ selectedEditions: [activeBoard.id] });
    onClose && onClose();
  }

  function chooseFromPicker(feed) {
    const added = addFeedToBoard(feed);
    setPicker(null);
    setAddInput("");
    setStatus(`Added: ${added.name}`);
  }

  function setFeedStatusFor(id, msg) {
    setFeedStatus(s => ({ ...s, [id]: msg }));
  }

  async function testFeed(feed) {
    setFeedStatusFor(feed.id, "Testing…");
    try {
      const data = await getFeed({ feed, proxyBase });
      setFeedStatusFor(feed.id, `OK — ${data.articles.length} items`);
    } catch (e) {
      setFeedStatusFor(feed.id, "Error: " + (e.message || String(e)));
    }
  }

  function exportConfig() {
    const json = JSON.stringify(customBoards, null, 2);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "newsmap-boards.json";
    a.click();
    URL.revokeObjectURL(url);
  }

  function importConfig(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (!Array.isArray(parsed)) throw new Error("Expected an array of boards");
        // Merge by id, imported boards win.
        const byId = new Map(customBoards.map(b => [b.id, b]));
        for (const b of parsed) {
          if (b && b.id && Array.isArray(b.feeds)) byId.set(b.id, b);
        }
        const merged = Array.from(byId.values());
        commit(merged);
        setActiveBoardId(parsed[0]?.id || activeBoardId);
        setStatus(`Imported ${parsed.length} board(s).`);
      } catch (err) {
        setStatus("Import failed: " + err.message);
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  }

  return (
    <div className="App-formgroup App-BoardManager">
      <p className="App-board-help">
        Show your own RSS/Atom feeds in the treemap, grouped into boards. Create a
        board, paste any website or feed link (we find the feed for you), then hit
        View. Boards are saved on this device.
      </p>
      <div>
        <span className="App-board-sublabel">Step 1 · Create a board</span>
        <div className="App-board-row">
          <input
            type="text"
            placeholder="New board name (e.g. My Tech News)"
            value={newBoardName}
            onChange={e => setNewBoardName(e.target.value)}
            onKeyDown={e => { if (e.key === "Enter") addBoard(); }}
            style={{ flex: 1 }}
          />
          <button className="App-btn-primary" onClick={addBoard}>Add board</button>
        </div>

        {customBoards.length > 0 &&
          <div className="App-board-row" style={{ marginTop: 8 }}>
            <select value={activeBoard ? activeBoard.id : ""} onChange={e => setActiveBoardId(e.target.value)}>
              {customBoards.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
            {activeBoard &&
              <>
                <input
                  type="text"
                  value={activeBoard.name}
                  onChange={e => renameBoard(e.target.value)}
                  title="Rename board"
                />
                <button onClick={deleteBoard} title="Delete this board">Delete</button>
              </>
            }
          </div>
        }

        {activeBoard &&
          <div style={{ marginTop: 8 }}>
            <span className="App-board-sublabel">Step 2 · Add a feed to “{activeBoard.name}”</span>
            <div className="App-board-row">
              <input
                type="text"
                placeholder="Paste a site address or feed URL — e.g. arstechnica.com"
                value={addInput}
                onChange={e => setAddInput(e.target.value)}
                onKeyDown={e => { if (e.key === "Enter") handleAdd(); }}
                style={{ flex: 1 }}
              />
              <button className="App-btn-primary" onClick={handleAdd} disabled={busy}>{busy ? "…" : "Add feed"}</button>
            </div>

            {status && <p className="App-board-status">{status}</p>}

            {picker &&
              <ul className="App-board-picker">
                {picker.map(f => (
                  <li key={f.url}>
                    <button className="App-board-pick" onClick={() => chooseFromPicker(f)}>
                      <span className="App-board-pick-title">
                        {f.title || f.url}
                        <span className="App-board-pick-type">{f.type}</span>
                      </span>
                      <span className="App-board-pick-url">{prettyFeedUrl(f.url)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            }

            <ul className="App-feed-list">
              {activeBoard.feeds.map((feed, i) => (
                <li key={feed.id} className="App-feed-item">
                  <input
                    type="color"
                    value={/^#[0-9a-f]{6}$/i.test(feed.colour) ? feed.colour : "#888888"}
                    onChange={e => updateFeed(feed.id, { colour: e.target.value })}
                    title="Feed colour"
                  />
                  <input
                    type="text"
                    value={feed.name}
                    onChange={e => updateFeed(feed.id, { name: e.target.value })}
                    placeholder="Name"
                    style={{ flex: 1 }}
                  />
                  <input
                    type="text"
                    value={feed.url}
                    onChange={e => updateFeed(feed.id, { url: e.target.value })}
                    placeholder="Feed URL"
                    style={{ flex: 2 }}
                  />
                  <button onClick={() => testFeed(feed)} title="Test feed">Test</button>
                  <button onClick={() => moveFeed(i, -1)} title="Move up" disabled={i === 0}>↑</button>
                  <button onClick={() => moveFeed(i, 1)} title="Move down" disabled={i === activeBoard.feeds.length - 1}>↓</button>
                  <button onClick={() => removeFeed(feed.id)} title="Remove feed">✕</button>
                  {feedStatus[feed.id] && <span className="App-board-status" style={{ flexBasis: "100%" }}>{feedStatus[feed.id]}</span>}
                </li>
              ))}
              {activeBoard.feeds.length === 0 &&
                <li className="App-board-empty" style={{ listStyle: "none" }}>
                  No feeds yet. Paste a site address above and hit <strong>Add feed</strong> —
                  try <code>arstechnica.com</code> or <code>theverge.com</code>.
                </li>
              }
            </ul>

            {activeBoard.feeds.length > 0 &&
              <>
                <span className="App-board-sublabel">Step 3 · View it</span>
                {selectedEditions.length === 1 && selectedEditions[0] === activeBoard.id ?
                  <p className="App-board-status" style={{ margin: 0 }}>
                    ✓ Now showing “{activeBoard.name}” in the treemap.
                  </p> :
                  <button className="App-btn-primary App-btn-block" onClick={viewBoard}>
                    ▶ View “{activeBoard.name}” now
                  </button>
                }
              </>
            }
          </div>
        }

        <div className="App-board-row" style={{ marginTop: 8 }}>
          <button onClick={exportConfig} disabled={customBoards.length === 0}>Export JSON</button>
          <label className="btn-link" style={{ cursor: "pointer" }}>
            Import JSON
            <input type="file" accept="application/json" onChange={importConfig} style={{ display: "none" }} />
          </label>
        </div>
      </div>
    </div>
  );
}

function DonationLink({ link }) {
  const [showDonationLink, setShowDonationLink] = useState(false);

  return (
    <div style={{ flex: 1 }}>
      {showDonationLink ?
        <p style={{ fontSize: "0.8em" }}>
          If you find NewsMap.JS useful, donations are very much appreciated to
          help pay for associated hosting costs.{' '}
          <a href={link} target="_blank" rel="noopener">{link}</a>.
        </p> :
        <p>
          <button onClick={() => setShowDonationLink(true)} className="btn-link">
            I want to help with hosting costs.
          </button>
        </p>
      }
    </div>
  );
}
