import { OriginBadge } from "../ui";

export interface DocumentInfo {
  doc_id: string;
  title: string;
  doc_type: string;
  origin: string;
  visibility: string;
  source_url: string | null;
  chunks: number;
}

const VISIBILITY: Record<string, string> = { all: "Everyone", sales: "Sales only", service: "Service only" };

export function DocumentsView({ documents }: { documents: DocumentInfo[] }) {
  return (
    <section>
      <h2>What the copilot knows</h2>
      <p className="lede">Manufacturer documents are public files from De'Longhi. The rest stand in for a company's internal knowledge. They are synthetic, with fictional prices, customers and tickets.</p>
      <div className="table-wrap">
        <table className="events">
          <thead>
            <tr><th>Document</th><th>Origin</th><th>Type</th><th>Who can see it</th><th className="num">Passages</th></tr>
          </thead>
          <tbody>
            {documents.map((d) => (
              <tr key={d.doc_id}>
                <td>{d.source_url ? <a href={d.source_url} target="_blank" rel="noreferrer noopener">{d.title}</a> : d.title}</td>
                <td><OriginBadge origin={d.origin} /></td>
                <td>{d.doc_type.replace(/_/g, " ")}</td>
                <td>{VISIBILITY[d.visibility] ?? d.visibility}</td>
                <td className="num">{d.chunks}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
