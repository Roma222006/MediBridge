import React from 'react';
import { useTranslation } from 'react-i18next';

export function Skeleton({ width = '100%', height = '20px', radius = 'var(--radius-badge)', className = '', style = {} }) {
  return (
    <div
      className={`skeleton ${className}`.trim()}
      style={{
        width,
        height,
        borderRadius: radius,
        ...style
      }}
      aria-hidden="true"
    />
  );
}

export function TableSkeleton({ rows = 5, columns = 4 }) {
  const { t } = useTranslation();
  return (
    <div className="table-container" aria-busy="true" aria-label={t('common.actions.loadingTableData')}>
      <table>
        <thead>
          <tr>
            {Array.from({ length: columns }).map((_, idx) => (
              <th key={idx}>
                <Skeleton height="16px" width="70%" />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: rows }).map((_, rIdx) => (
            <tr key={rIdx}>
              {Array.from({ length: columns }).map((_, cIdx) => (
                <td key={cIdx}>
                  <Skeleton height="16px" width={cIdx === 0 ? '80%' : '50%'} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default Skeleton;
