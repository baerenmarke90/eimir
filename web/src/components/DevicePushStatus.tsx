import {
  type MouseEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { DevicePushController } from '../client/devicePush';
import {
  devicePushAction,
  devicePushDiagnostic,
  devicePushStatusKey,
  useTestBuild,
} from '../client/devicePushPresentation';
import { useTranslation } from '../i18n';
import { EimirIcon } from './EimirIcon';
import { ShortTaskSheet } from './ShortTaskSheet';

type PushAct = { labelKey: string; run: () => Promise<void>; quiet?: boolean };

/** Nothing is known to be wrong here; the answer can simply be asked again. */
const CHECKABLE = new Set([
  'PUSH_DEVICE_STATUS_UNAVAILABLE',
  'PUSH_BROWSER_OFFLINE',
  'PUSH_BROWSER_PERMISSION_DENIED',
  'PUSH_BROWSER_OTHER_ACCOUNT',
  'PUSH_BROWSER_UPDATE_PENDING',
]);
/** The reason says it all: whether push arrives is unknown or unchanged. */
const SELF_EXPLAINING = new Set([
  'PUSH_DEVICE_STATUS_UNAVAILABLE',
  'PUSH_BROWSER_OFFLINE',
  'PUSH_DEVICE_DISABLE_FAILED',
  'PUSH_DEVICE_CLEANUP_PENDING',
]);

/** What the state, the reason and the fitting actions are, in this order. */
function answer(push: DevicePushController): {
  look: 'on' | 'progress' | 'plain';
  titleKey: string;
  reasonKey?: string;
  acts: PushAct[];
} {
  const { state, error, registered } = push;
  const statusKey = devicePushStatusKey(push);
  const connecting = state === 'connecting' || (state === 'on' && !registered);
  if (connecting)
    return {
      look: 'progress',
      titleKey: error ? statusKey : 'notificationSettings.deviceConnecting',
      acts: [{ labelKey: 'common.cancel', run: push.disable, quiet: true }],
    };
  if (state === 'loading' || state === 'disconnecting')
    return { look: 'progress', titleKey: statusKey, acts: [] };

  const turnOff: PushAct = {
    labelKey: 'notificationSettings.pushTurnOff',
    run: push.disable,
    quiet: true,
  };
  if (state === 'on' && !error)
    return {
      look: 'on',
      titleKey: push.browser
        ? 'notificationSettings.pushOnBrowser'
        : 'notificationSettings.pushOn',
      acts: [turnOff],
    };

  const acts: PushAct[] = [];
  const action = devicePushAction(push);
  const disableFailed = error === 'PUSH_DEVICE_DISABLE_FAILED';
  if (error && CHECKABLE.has(error))
    acts.push({
      labelKey: 'notificationSettings.pushCheck',
      run: push.recheck,
    });
  else if (action === 'openSettings')
    acts.push({
      labelKey: 'notificationSettings.deviceOpenSettings',
      run: push.openSettings,
    });
  else if (action === 'enable' && !disableFailed)
    acts.push({
      labelKey:
        error === 'NO_PUSH_DISTRIBUTOR'
          ? 'notificationSettings.pushPickService'
          : registered
            ? 'common.retry'
            : 'notificationSettings.pushTurnOn',
      run: push.enable,
    });
  if (registered || disableFailed) acts.push(turnOff);

  if (state === 'off' && !error)
    return {
      look: 'plain',
      titleKey: push.browser
        ? 'notificationSettings.pushOffBrowser'
        : 'notificationSettings.pushOff',
      reasonKey: 'notificationSettings.pushOffHint',
      acts,
    };
  if (!error ? state === 'unavailable' : SELF_EXPLAINING.has(error))
    return { look: 'plain', titleKey: statusKey, acts };
  return {
    look: 'plain',
    titleKey: 'notificationSettings.pushNotHere',
    reasonKey: statusKey,
    acts,
  };
}

/** Whether push arrives on this device, and the one thing to do about it. */
export function DevicePushStatus({
  devicePush,
}: {
  devicePush: DevicePushController;
}) {
  const { t } = useTranslation();
  const titleId = useId();
  const testBuild = useTestBuild();
  const [contentsOpen, setContentsOpen] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  const tapped = useRef<HTMLElement | null>(null);

  // The tapped action leaves with the state it belonged to. Focus stays here.
  useLayoutEffect(() => {
    if (!tapped.current || tapped.current.isConnected) return;
    tapped.current = null;
    if (!document.activeElement || document.activeElement === document.body)
      card.current?.focus({ preventScroll: true });
  });

  if (!devicePush.available && !devicePush.browser) return null;
  const { look, titleKey, reasonKey, acts } = devicePush.available
    ? answer(devicePush)
    : {
        look: 'plain' as const,
        titleKey: 'notificationSettings.pushNotInBrowser',
        reasonKey: undefined,
        acts: [],
      };
  const diagnostic = devicePushDiagnostic(devicePush, testBuild);

  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset would announce a form.
    <div
      ref={card}
      className={`notification-push is-${look}`}
      role="group"
      aria-labelledby={titleId}
      tabIndex={-1}
    >
      <div className="notification-push-answer" role="status">
        {look === 'on' ? (
          <span className="notification-push-dot" aria-hidden="true" />
        ) : look === 'progress' ? (
          <EimirIcon name="rotate" className="eimir-motion-loading-spin" />
        ) : null}
        <strong id={titleId}>{t(titleKey)}</strong>
        {reasonKey ? <span>{t(reasonKey)}</span> : null}
      </div>
      {acts.map(({ labelKey, run, quiet }) => (
        <button
          key={labelKey}
          type="button"
          className={quiet ? 'tertiary' : undefined}
          onClick={(event: MouseEvent<HTMLButtonElement>) => {
            tapped.current = event.currentTarget;
            void run();
          }}
        >
          {t(labelKey)}
        </button>
      ))}
      {diagnostic ? (
        <p className="notification-push-note">
          {t('notificationSettings.deviceDiagnostic', { code: diagnostic })}
        </p>
      ) : null}
      {devicePush.browser ? null : (
        <button
          type="button"
          className="notification-push-contents"
          onClick={() => setContentsOpen(true)}
        >
          {t('notificationSettings.pushContents')}
        </button>
      )}
      <ShortTaskSheet
        open={contentsOpen}
        title={t('notificationSettings.pushContents')}
        onClose={() => setContentsOpen(false)}
      >
        <p>
          {t(
            devicePush.neutralPreview
              ? 'notificationSettings.iosDeviceIntro'
              : 'notificationSettings.deviceIntro',
          )}
        </p>
      </ShortTaskSheet>
    </div>
  );
}
