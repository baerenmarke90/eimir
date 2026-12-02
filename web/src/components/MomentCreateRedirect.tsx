import { Navigate, useLocation } from 'react-router-dom';
import {
  MOMENT_KIND_PARAM,
  type MomentKindPreset,
} from '../client/momentKindPreset';
import { MEMORY_CREATE_ROUTE } from '../client/routes';

/**
 * The create pages of a Heart Moment and a Milestone became the one moment
 * editor. Their old links still work: they open it with the feeling or the
 * milestone already chosen and keep the task's navigation state (origin,
 * source plan, shared voice note).
 */
export function MomentCreateRedirect({ preset }: { preset: MomentKindPreset }) {
  const location = useLocation();
  const search = new URLSearchParams(location.search);
  search.set(MOMENT_KIND_PARAM, preset);
  return (
    <Navigate
      replace
      to={`${MEMORY_CREATE_ROUTE}?${search.toString()}`}
      state={location.state}
    />
  );
}
