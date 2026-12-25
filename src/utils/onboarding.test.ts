import assert from 'node:assert/strict';
import test from 'node:test';
import { useArchStore } from '../store/useArchStore';
import { hasSavedCanvasState, isDeepLink, shouldShowOnboardingOnBoot } from './onboarding';

const blankLocation = { hash: '', search: '' };

test('onboarding shows only for first-time visitors without deep links or saved canvas state', () => {
  assert.equal(shouldShowOnboardingOnBoot({ dismissed: false, location: blankLocation, readSessionState: () => undefined }), true);
  assert.equal(shouldShowOnboardingOnBoot({ dismissed: true, location: blankLocation, readSessionState: () => undefined }), false);
});

test('deep links suppress onboarding', () => {
  for (const location of [
    { hash: '#arch=compressed', search: '' },
    { hash: '', search: '?challenge=daily-08-alb-path-routing-tls-auto-scaling' },
    { hash: '', search: '?example=multi-az-saas' },
  ]) {
    assert.equal(isDeepLink(location), true);
    assert.equal(shouldShowOnboardingOnBoot({ dismissed: false, location, readSessionState: () => undefined }), false);
  }
});

test('saved canvas/session state suppresses onboarding', () => {
  const saved = { projectName: 'My VPC', nodes: [{ id: 'vpc-1' }], edges: [], viewport: undefined };
  assert.equal(hasSavedCanvasState(saved), true);
  assert.equal(shouldShowOnboardingOnBoot({ dismissed: false, location: blankLocation, readSessionState: () => saved }), false);

  assert.equal(hasSavedCanvasState({ projectName: 'Untitled AWS Architecture', nodes: [], edges: [], viewport: { x: 0, y: 0, zoom: 1 } }), true);
  assert.equal(hasSavedCanvasState({ projectName: 'Untitled AWS Architecture', nodes: [], edges: [] }), false);
});

test('store starts blank and clearCanvas empties nodes, edges, security groups and camera', () => {
  const store = useArchStore.getState();
  assert.deepEqual(store.nodes, []);
  assert.deepEqual(store.edges, []);
  assert.deepEqual(store.securityGroups, []);

  useArchStore.setState({
    nodes: [{
      id: 'vpc-1',
      type: 'service',
      position: { x: 0, y: 0 },
      data: { label: 'VPC', serviceType: 'vpc', config: {}, securityGroupIds: [] },
    }],
    securityGroups: [{ id: 'sg-1', name: 'web', description: '', rules: [] }],
    viewport: { x: 10, y: 20, zoom: 1 },
  });
  assert.ok(useArchStore.getState().nodes.length > 0);
  assert.ok(useArchStore.getState().securityGroups.length > 0);

  useArchStore.getState().clearCanvas();
  assert.deepEqual(useArchStore.getState().nodes, []);
  assert.deepEqual(useArchStore.getState().edges, []);
  assert.deepEqual(useArchStore.getState().securityGroups, []);
  assert.equal(useArchStore.getState().viewport, undefined);
  assert.equal(useArchStore.getState().selectedNodeId, null);
  assert.equal(useArchStore.getState().selectedEdgeId, null);
  assert.deepEqual(hasSavedCanvasState(useArchStore.getState()), false);
});
