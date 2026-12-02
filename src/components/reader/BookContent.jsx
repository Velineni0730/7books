import { Fragment, memo } from "react";
import { assetUrl } from "../../lib/api";

// Renders book.json blocks with EXACTLY the class names the PDF exporter emits
// (see 7books-backend/python/export_pdf.py) so screen and paper stay in sync.

function Runs({ runs }) {
  return runs.map(([t, f], i) => {
    let n = t;
    if (f & 8) n = <span className="rc">{n}</span>;
    if (f & 4) n = <sup>{n}</sup>;
    if (f & 2) n = <i>{n}</i>;
    if (f & 1) n = <b>{n}</b>;
    return <Fragment key={i}>{n}</Fragment>;
  });
}

// First letter of the first long paragraph after a chapter/section heading.
function DropRuns({ runs }) {
  const out = [];
  let done = false;
  runs.forEach(([t, f], i) => {
    if (!done) {
      const m = /^(\s*)(\p{L})/u.exec(t);
      if (m) {
        done = true;
        const rest = [t.slice(m[0].length), f];
        out.push(
          <Fragment key={`d${i}`}>
            {m[1]}
            <span className="dc">{m[2]}</span>
          </Fragment>,
        );
        if (rest[0]) out.push(<Runs key={`r${i}`} runs={[rest]} />);
        return;
      }
    }
    out.push(<Runs key={i} runs={[[t, f]]} />);
  });
  return out;
}

const ind = (b) => (b.i ? ` in${b.i}` : "");

function Block({ b, i, prev, assetBase, chapters, selected }) {
  const sel = selected ? " is-selected" : "";
  switch (b.t) {
    case "h": {
      const Tag = `h${Math.min(3, Math.max(1, b.l))}`;
      const start = chapters && b.l === 1 && i > 0 ? " chapter-start" : "";
      return <Tag id={`b${i}`} data-i={i} className={`h h${b.l}${b.a === "c" ? " c" : ""}${start}${sel}`}>{b.x}</Tag>;
    }
    case "p": {
      const len = b.r.reduce((n, r) => n + r[0].length, 0);
      const drop = prev && prev.t === "h" && prev.l <= 2 && len >= 120 && !b.a;
      const cls = `p${b.fi ? " fi" : ""}${ind(b)}${b.a === "c" ? " c" : b.a === "r" ? " r" : ""}${sel}`;
      return <p data-i={i} className={cls}>{drop ? <DropRuns runs={b.r} /> : <Runs runs={b.r} />}</p>;
    }
    case "q":
      return <blockquote data-i={i} className={`q${ind(b)}${sel}`}><Runs runs={b.r} /></blockquote>;
    case "li":
      return b.o ? (
        <div data-i={i} className={`li${ind(b)}${sel}`}><span className="m">{b.m}</span><Runs runs={b.r} /></div>
      ) : (
        <div data-i={i} className={`li u${ind(b)}${sel}`}><Runs runs={b.r} /></div>
      );
    case "v":
      return <p data-i={i} className={`v${b.a === "c" ? " c" : ""}${sel}`}>{b.x}</p>;
    case "pre":
      return <pre data-i={i} className={`code${sel}`}>{b.x}</pre>;
    case "img":
      return (
        <figure data-i={i} className={`fig${sel}`}>
          <img src={assetUrl(`${assetBase}/${b.src}`)} alt={b.cap || ""} width={b.w || undefined} height={b.h || undefined} decoding="async" />
          {b.cap && <figcaption>{b.cap}</figcaption>}
        </figure>
      );
    case "tbl":
      return (
        <table data-i={i} className={`tbl${sel}`}>
          <tbody>
            {b.rows.map((row, ri) => (
              <tr key={ri}>
                {row.map((c, ci) => (b.hd && ri === 0 ? <th key={ci}>{c}</th> : <td key={ci}>{c}</td>))}
              </tr>
            ))}
          </tbody>
        </table>
      );
    case "ti":
      return <p data-i={i} className="ti">{b.x}</p>;
    default:
      return null;
  }
}

const BookContent = memo(function BookContent({ blocks, assetBase, chapters, selected }) {
  return blocks.map((b, i) => (
    <Block key={i} b={b} i={i} prev={blocks[i - 1]} assetBase={assetBase} chapters={chapters} selected={selected === i} />
  ));
});

export default BookContent;

// The first "page": the book's own cover art, or a typographic cover built from the title.
export function CoverCard({ cover, title, author, assetBase }) {
  const useImg = cover?.img && (cover?.art || !cover?.lines?.length);
  return (
    <>
      <div className="cover-card">
        {useImg ? (
          <img src={assetUrl(`${assetBase}/${cover.img}`)} alt={`Cover of ${title}`} />
        ) : (
          <div className="cover-type">
            <div className="ct-rule" />
            <h1>{title}</h1>
            {author && <p>{author}</p>}
          </div>
        )}
      </div>
    </>
  );
}
