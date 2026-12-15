import React from 'react';
import { bind, clear } from 'size-sensor';
import EChartsReactCore from '../../src/core';
import { createDiv, destroy, removeDom, render } from '../utils';

jest.mock('size-sensor');
const bindSensor = bind as jest.MockedFunction<typeof bind>;

function createChart() {
  let finish: () => void;
  return {
    on(event: string, listener: () => void) {
      if (event === 'finished') finish = listener;
    },
    finish: () => finish(),
    setOption: jest.fn(),
    hideLoading: jest.fn(),
    resize: jest.fn(),
  };
}

function setup(container: HTMLElement, autoResize?: boolean) {
  let currentChart: ReturnType<typeof createChart> | undefined;
  const echarts = {
    init: () => (currentChart = createChart()),
    getInstanceByDom: () => currentChart,
    dispose() {
      currentChart = undefined;
    },
  };
  const unbind = jest.fn();
  bindSensor.mockReturnValue(unbind);

  const chartReady = new Promise<void>((resolve) => {
    render(
      <EChartsReactCore echarts={echarts} option={{}} autoResize={autoResize} onChartReady={() => resolve()} />,
      container
    );
  });

  function getChart() {
    if (!currentChart) throw new Error('Expected an ECharts instance');
    return currentChart;
  }

  async function finishInitialization() {
    getChart().finish();
    await chartReady;
    return getChart();
  }

  return { echarts, unbind, finishInitialization };
}

describe('resize cleanup', () => {
  let container: HTMLElement;

  beforeEach(() => {
    jest.clearAllMocks();
    container = createDiv();
  });

  afterEach(() => {
    destroy(container);
    removeDom(container);
  });

  it('skips resize cleanup if unmounted before ECharts finishes', () => {
    const { echarts } = setup(container);
    destroy(container);

    expect(bind).not.toHaveBeenCalled();
    expect(clear).not.toHaveBeenCalled();
    expect(echarts.getInstanceByDom()).toBeUndefined();
  });

  it('unsubscribes once after binding and preserves resize behavior', async () => {
    const { echarts, unbind, finishInitialization } = setup(container);
    const activeChart = await finishInitialization();

    expect(bind).toHaveBeenCalledTimes(1);
    const [element, resize] = bindSensor.mock.calls[0];
    resize(element); // size-sensor's initial callback
    expect(activeChart.resize).not.toHaveBeenCalled();
    resize(element);
    expect(activeChart.resize).toHaveBeenCalledTimes(1);

    destroy(container);
    expect(unbind).toHaveBeenCalledTimes(1);
    expect(clear).not.toHaveBeenCalled();
    expect(echarts.getInstanceByDom()).toBeUndefined();
  });

  it('never binds or clears a sensor when autoResize is disabled', async () => {
    const { finishInitialization } = setup(container, false);
    await finishInitialization();

    destroy(container);
    expect(bind).not.toHaveBeenCalled();
    expect(clear).not.toHaveBeenCalled();
  });
});
