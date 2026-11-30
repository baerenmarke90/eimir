// @vitest-environment jsdom
import { onlineManager } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import {
  type OptionalModule,
  OptionalPart,
  optionalModule,
  useModuleMissing,
} from './optionalModule';

const Content = ({ name }: { name: string }) => <p>{name}</p>;
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve)));

afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
});

function Page({ chunk }: { chunk: OptionalModule<{ name: string }> }) {
  return (
    <>
      <p>{useModuleMissing(chunk) ? 'missing' : 'rest'}</p>
      <OptionalPart chunk={chunk} partProps={{ name: 'module' }} />
    </>
  );
}

function setup(load: () => Promise<typeof Content>) {
  const spy = vi.fn(load);
  return { chunk: optionalModule(spy), spy };
}

it('leaves out only itself when its code cannot load', async () => {
  const { chunk } = setup(() => Promise.reject(new TypeError('chunk')));
  render(<Page chunk={chunk} />);
  await settle();
  expect(screen.getByText('missing')).toBeTruthy();
  expect(screen.queryByText('module')).toBeNull();
});

it('asks for its code only once the connection is there', async () => {
  onlineManager.setOnline(false);
  const { chunk, spy } = setup(async () => Content);
  render(<Page chunk={chunk} />);
  await settle();
  expect(spy).not.toHaveBeenCalled();
  expect(screen.getByText('missing')).toBeTruthy();
  act(() => onlineManager.setOnline(true));
  await settle();
  expect(screen.getByText('module')).toBeTruthy();
  expect(screen.getByText('rest')).toBeTruthy();
});

it('loads offline what the service worker may have kept', async () => {
  onlineManager.setOnline(false);
  vi.stubGlobal('navigator', {
    onLine: false,
    serviceWorker: { controller: {} },
  });
  const { chunk } = setup(async () => Content);
  render(<Page chunk={chunk} />);
  await settle();
  vi.unstubAllGlobals();
  expect(screen.getByText('module')).toBeTruthy();
});

it('loads once and renders at once on a later mount', async () => {
  const { chunk, spy } = setup(async () => Content);
  const view = render(<Page chunk={chunk} />);
  await settle();
  view.unmount();
  render(<Page chunk={chunk} />);
  expect(screen.getByText('module')).toBeTruthy();
  expect(spy).toHaveBeenCalledTimes(1);
});
