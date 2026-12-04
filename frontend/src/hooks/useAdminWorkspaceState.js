import { useState, useEffect, useRef } from 'react';
import { api } from '../services/api';

/**
 * Shared MongoDB persistence hook for Hospital Admin operational sections
 * (/api/v1/admin/workspace/:section backed by Hospital.workspaceData).
 */
export function useAdminWorkspaceState(section, defaultData) {
  const [data, setData] = useState(defaultData);
  const dataRef = useRef(defaultData);

  const updateData = (nextValue) => {
    dataRef.current = nextValue;
    setData(nextValue);
  };

  useEffect(() => {
    let active = true;
    api
      .get(`/admin/workspace/${section}`)
      .then((res) => {
        if (active && res.data?.success && res.data.data !== null && res.data.data !== undefined) {
          const isCompatibleType = Array.isArray(defaultData)
            ? Array.isArray(res.data.data)
            : typeof res.data.data === typeof defaultData;
          if (isCompatibleType) {
            updateData(res.data.data);
          }
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [section]);

  const saveData = async (nextOrUpdater) => {
    const computed =
      typeof nextOrUpdater === 'function' ? nextOrUpdater(dataRef.current) : nextOrUpdater;
    updateData(computed);
    try {
      const res = await api.patch(`/admin/workspace/${section}`, { data: computed });
      if (res.data?.success && res.data.data !== undefined && res.data.data !== null) {
        updateData(res.data.data);
      }
    } catch (err) {
      console.warn(`[AdminWorkspace:${section}] Save warning:`, err.message);
    }
    return computed;
  };

  return [data, saveData, updateData];
}
