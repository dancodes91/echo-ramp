import { corridorNote, corridors, currencyLine } from '../content';
import pages from '../pages.module.css';

export function CorridorList() {
  return (
    <div>
      <p className={pages.note}>{currencyLine}</p>
      <div className={pages.tableWrap}>
        <table className={pages.table}>
          <thead>
            <tr>
              <th>Corridor</th>
              <th>Currencies</th>
              <th>Trade it serves</th>
            </tr>
          </thead>
          <tbody>
            {corridors.map((corridor) => (
              <tr key={corridor.id}>
                <td>
                  {corridor.name}
                  {corridor.coming ? <span className={pages.coming}> Coming</span> : null}
                </td>
                <td>{corridor.currencies}</td>
                <td>{corridor.trade}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className={pages.note}>{corridorNote}</p>
    </div>
  );
}
