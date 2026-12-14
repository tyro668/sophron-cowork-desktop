import { DataViewPage } from '../features/data/pages/DataViewPage';
import './data-view/workspace.css';

export function DataView() {
  return (
    <div className="data-workspace contents">
      <DataViewPage />
    </div>
  );
}
