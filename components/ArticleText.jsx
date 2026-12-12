// firstClassName, when given, styles only the first paragraph (an article's lead) differently.
export default function ArticleText({ text, className, firstClassName }) {
  const content = typeof text === "string" ? text : "";
  const markers = [...content.matchAll(/(^|\s)(\d+)\.\s+/g)].map(match => ({
    number: Number(match[2]),
    start: match.index + match[1].length,
    contentStart: match.index + match[0].length,
  }));
  const firstIndex = markers.findIndex((marker, index) =>
    marker.number === 1 && (
      markers[index + 1]?.number === 2 || marker.start === 0 || content.slice(0, marker.start).endsWith("\n")
    ));
  const listMarkers = [];
  if (firstIndex >= 0) {
    let expected = 1;
    for (const marker of markers.slice(firstIndex)) {
      if (marker.number !== expected) break;
      listMarkers.push(marker);
      expected++;
    }
  }
  let rendered = 0;
  const renderParagraphs = (value, keyPrefix) => value.split(/\n{2,}/).map(part => part.trim()).filter(Boolean)
    .map((part, index) => <p key={keyPrefix + index} className={(rendered++ === 0 && firstClassName) || className}
      style={{ whiteSpace: "pre-wrap" }}>{part}</p>);

  const startsList = listMarkers.length > 0 &&
    (listMarkers[0].start === 0 || content.slice(0, listMarkers[0].start).endsWith("\n"));
  if (listMarkers.length < 2 && !startsList) {
    return <>{renderParagraphs(content, "text-")}</>;
  }

  const before = content.slice(0, listMarkers[0].start);
  const finalItem = content.slice(listMarkers[listMarkers.length - 1].contentStart);
  const trailingBreak = finalItem.search(/\n{2,}/);
  const items = listMarkers.map((marker, index) => {
    if (index < listMarkers.length - 1) return content.slice(marker.contentStart, listMarkers[index + 1].start).trim();
    return (trailingBreak < 0 ? finalItem : finalItem.slice(0, trailingBreak)).trim();
  });
  const after = trailingBreak < 0 ? "" : finalItem.slice(trailingBreak).trim();
  return <>
    {renderParagraphs(before, "text-")}
    <ol className="article-content-list">
      {items.map((item, index) => <li key={index}>{item}</li>)}
    </ol>
    {renderParagraphs(after, "after-")}
  </>;
}
