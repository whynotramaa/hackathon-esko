import { getVersion } from "@/lib/project";

export default async function PrintPage({ params }: PageProps<"/print/[id]/[version]">) {
  const { id, version } = await params;
  const { snapshot: s, diff } = await getVersion(id, Number(version));
  const live = s.rows.filter((r) => r.status !== "rejected");
  const changed = new Set([...diff.added, ...diff.changed.map((c) => c.id)]);
  return (
    <div className="mx-auto max-w-[1100px] bg-white px-6 py-6 text-[11px] leading-snug text-neutral-900">
      <header className="mb-5 flex items-end justify-between border-b border-neutral-300 pb-3">
        <div>
          <p className="text-[10px] tracking-wide text-neutral-500 uppercase">Revision brief</p>
          <h1 className="text-xl font-semibold">{s.project.name}</h1>
          <p className="text-neutral-600">{s.artwork.fileName} · {s.project.marketName}</p>
        </div>
        <div className="text-right">
          <p className="text-lg font-semibold">v{s.version}</p>
          <p className="text-neutral-600">{new Date(s.createdAt).toLocaleString()}</p>
        </div>
      </header>
      {diff.base && (
        <section className="mb-4 rounded border border-neutral-300 p-3">
          <h2 className="mb-1 font-semibold">Changes since v{diff.base}</h2>
          {diff.changed.map((c) => <p key={c.id}><b>{c.element}:</b> <s className="text-neutral-500">{c.before}</s> → {c.after}</p>)}
          {diff.added.map((a) => <p key={a}>Added: {s.rows.find((r) => r.id === a)?.element}</p>)}
          {diff.removed.map((a) => <p key={a}>Removed: {a}</p>)}
        </section>
      )}
      <table className="w-full border-collapse">
        <thead>
          <tr className="border-b border-neutral-400 text-left text-[10px] text-neutral-600 uppercase">
            {["#", "Element", "Current value", "New value", "Location", "Reason", "Source"].map((h) => <th key={h} className="px-1.5 py-1.5 font-medium">{h}</th>)}
          </tr>
        </thead>
        <tbody>
          {live.map((r, i) => (
            <tr key={r.id} className="break-inside-avoid border-b border-neutral-200 align-top">
              <td className="px-1.5 py-1.5">{i + 1}</td>
              <td className="px-1.5 py-1.5 font-medium">{r.element}</td>
              <td className="px-1.5 py-1.5 text-neutral-600">{r.current}</td>
              <td className={`px-1.5 py-1.5 ${changed.has(r.id) && diff.base ? "bg-amber-100" : ""}`}>{r.finalNext}{r.note && <span className="mt-0.5 block text-neutral-500">{r.note}</span>}</td>
              <td className="px-1.5 py-1.5 text-neutral-600">{r.location}</td>
              <td className="px-1.5 py-1.5">{r.reason}</td>
              <td className="px-1.5 py-1.5">{r.source.type === "email" ? `“${r.source.quote ?? r.source.text}”` : r.source.text}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <section className="mt-6 break-before-page">
        <h2 className="mb-2 text-sm font-semibold">Do not change</h2>
        <table className="w-full border-collapse">
          <tbody>
            {s.doNotChange.map((d) => (
              <tr key={d.elementId} className="break-inside-avoid border-b border-neutral-200 align-top">
                <td className="w-40 px-1.5 py-1 font-medium">{d.element}</td>
                <td className="w-24 px-1.5 py-1 text-neutral-600">{d.panel}</td>
                <td className="px-1.5 py-1">{d.text}{d.note && <span className="block text-neutral-500">{d.note}</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {s.questions.length > 0 && (
        <section className="mt-6 break-inside-avoid">
          <h2 className="mb-2 text-sm font-semibold">Questions and answers</h2>
          {s.questions.map((q) => <p key={q.number} className="mb-1"><b>Q{q.number}.</b> {q.text} <i className="text-neutral-600">{q.answer}</i></p>)}
        </section>
      )}
      {s.notes.length > 0 && (
        <section className="mt-6">
          <h2 className="mb-2 text-sm font-semibold">Notes</h2>
          <ul className="list-disc pl-4">{s.notes.map((n) => <li key={n}>{n}</li>)}</ul>
        </section>
      )}
    </div>
  );
}
