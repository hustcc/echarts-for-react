import type { ECharts } from 'echarts';
import React, { PureComponent } from 'react';
import { bind, clear } from 'size-sensor';
import { pick } from './helper/pick';
import { isFunction } from './helper/is-function';
import { isString } from './helper/is-string';
import { isEqual } from './helper/is-equal';
import { EChartsReactProps, EChartsInstance } from './types';

/**
 * core component for echarts binding
 */
export default class EChartsReactCore extends PureComponent<EChartsReactProps> {
  /**
   * echarts render container
   */
  public ele: HTMLElement;

  /**
   * size of the container the current echarts instance was created for.
   * used to tell a real container resize apart from the size-sensor's
   * initial "trigger once" callback, which must not cancel the init animation.
   */
  private containerWidth: number;
  private containerHeight: number;

  /**
   * echarts library entry
   */
  protected echarts: any;

  /**
   * Currently attached ECharts event listeners
   */
  private eventHandlerRefs: Record<string, Function>;

  constructor(props: EChartsReactProps) {
    super(props);

    this.echarts = props.echarts;
    this.ele = null;
    this.containerWidth = -1;
    this.containerHeight = -1;
    this.eventHandlerRefs = {};
  }

  componentDidMount() {
    this.renderNewEcharts();
  }

  // update
  componentDidUpdate(prevProps: EChartsReactProps) {
    /**
     * if shouldSetOption return false, then return, not update echarts options
     * default is true
     */
    const { shouldSetOption } = this.props;
    if (isFunction(shouldSetOption) && !shouldSetOption(prevProps, this.props)) {
      return;
    }

    // 以下属性修改的时候，需要 dispose 之后再新建
    // 1. 切换 theme 的时候
    // 2. 修改 opts 的时候
    if (!isEqual(prevProps.theme, this.props.theme) || !isEqual(prevProps.opts, this.props.opts)) {
      this.dispose();

      this.renderNewEcharts(); // 重建
      return;
    }

    // 修改 onEvent 的时候先移除历史事件再添加
    const echartsInstance = this.getEchartsInstance();
    if (!isEqual(prevProps.onEvents, this.props.onEvents)) {
      this.unbindEvents(echartsInstance);
      this.bindEvents(echartsInstance, this.props.onEvents);
    }

    // when these props are not isEqual, update echarts
    const pickKeys = ['option', 'notMerge', 'replaceMerge', 'lazyUpdate', 'showLoading', 'loadingOption'] as const;
    if (!isEqual(pick(this.props, pickKeys), pick(prevProps as any, pickKeys))) {
      this.updateEChartsOption();
    }

    /**
     * when style or class name updated, change size.
     */
    if (!isEqual(prevProps.style, this.props.style) || !isEqual(prevProps.className, this.props.className)) {
      this.resize();
    }
  }

  componentWillUnmount() {
    this.dispose();
  }

  /*
   * initialise an echarts instance
   */
  public async initEchartsInstance(): Promise<ECharts> {
    return new Promise((resolve) => {
      // create temporary echart instance
      this.echarts.init(this.ele, this.props.theme, this.props.opts);
      const echartsInstance = this.getEchartsInstance();

      echartsInstance.on('finished', () => {
        // get final width and height
        const width = this.ele.clientWidth;
        const height = this.ele.clientHeight;

        // remember the size the chart is initialised with
        this.containerWidth = width;
        this.containerHeight = height;

        // dispose temporary echart instance
        this.echarts.dispose(this.ele);

        // recreate echart instance
        // we use final width and height only if not originally provided as opts
        const opts = {
          width,
          height,
          ...this.props.opts,
        };
        resolve(this.echarts.init(this.ele, this.props.theme, opts));
      });
    });
  }

  /**
   * return the existing echart object
   */
  public getEchartsInstance(): ECharts {
    return this.echarts.getInstanceByDom(this.ele);
  }

  /**
   * dispose echarts and clear size-sensor
   */
  private dispose() {
    if (this.ele) {
      try {
        clear(this.ele);
      } catch (e) {
        console.warn(e);
      }
      // dispose echarts instance
      this.echarts.dispose(this.ele);
    }
  }

  /**
   * render a new echarts instance
   */
  private async renderNewEcharts() {
    const { onEvents, onChartReady, autoResize = true } = this.props;

    // 1. init echarts instance
    await this.initEchartsInstance();

    // 2. update echarts instance
    const echartsInstance = this.updateEChartsOption();

    // 3. bind events
    this.bindEvents(echartsInstance, onEvents || {});

    // 4. on chart ready
    if (isFunction(onChartReady)) onChartReady(echartsInstance);

    // 5. on resize
    if (this.ele && autoResize) {
      bind(this.ele, () => {
        this.resize();
      });
    }
  }

  // bind the events
  private bindEvents(instance, events: EChartsReactProps['onEvents']) {
    const _bindEvent = (eventName: string, func: Function) => {
      // ignore the event config which not satisfy
      if (isString(eventName) && isFunction(func)) {
        // binding event
        const handler = (param) => {
          func(param, instance);
        };

        instance.on(eventName, handler);

        // Store currently bound event handlers. This way we can unbind them
        // on next component update, before binding the new handlers.
        this.eventHandlerRefs[eventName] = handler;
      }
    };

    // loop and bind
    for (const eventName in events) {
      if (Object.prototype.hasOwnProperty.call(events, eventName)) {
        _bindEvent(eventName, events[eventName]);
      }
    }
  }

  /**
   * Unbind all currently bound event handlers. Importantly, this does not
   * unbind the `"finished"` event that is used for chart initialization.
   */
  private unbindEvents(instance: EChartsInstance) {
    for (const [eventName, listener] of Object.entries(this.eventHandlerRefs)) {
      instance.off(eventName, listener);
    }

    this.eventHandlerRefs = {};
  }

  /**
   * render the echarts
   */
  private updateEChartsOption(): EChartsInstance {
    const {
      option,
      notMerge = false,
      replaceMerge = null,
      lazyUpdate = false,
      showLoading,
      loadingOption = null,
    } = this.props;
    // 1. get or initial the echarts object
    const echartInstance = this.getEchartsInstance();
    // 2. set the echarts option
    echartInstance.setOption(option, { notMerge, replaceMerge, lazyUpdate });
    // 3. set loading mask
    if (showLoading) echartInstance.showLoading(loadingOption);
    else echartInstance.hideLoading();

    return echartInstance;
  }

  /**
   * resize wrapper
   */
  private resize() {
    const echartsInstance = this.getEchartsInstance();
    if (!echartsInstance || !this.ele) return;

    // 1. not initialised yet (the temporary instance is about to be disposed)
    if (this.containerWidth < 0 || this.containerHeight < 0) return;

    // 2. skip when the container size did not actually change.
    //    the size-sensor fires once on bind; resizing then would cancel the
    //    initial echarts animation without changing the layout.
    const { clientWidth: width, clientHeight: height } = this.ele;
    if (width === this.containerWidth && height === this.containerHeight) return;

    // 3. remember the new size before resizing (cheap re-entrancy guard)
    this.containerWidth = width;
    this.containerHeight = height;

    // 4. resize
    try {
      echartsInstance.resize({
        width: 'auto',
        height: 'auto',
      });
    } catch (e) {
      console.warn(e);
    }
  }

  render(): React.ReactElement {
    const {
      style,
      className = '',
      echarts,
      option,
      theme,
      notMerge,
      replaceMerge,
      lazyUpdate,
      showLoading,
      loadingOption,
      opts,
      onChartReady,
      onEvents,
      shouldSetOption,
      autoResize,
      ...divHTMLAttributes
    } = this.props;
    // default height = 300
    const newStyle = { height: 300, ...style };

    return (
      <div
        ref={(e: HTMLElement) => {
          this.ele = e;
        }}
        style={newStyle}
        className={`echarts-for-react ${className}`}
        {...divHTMLAttributes}
      />
    );
  }
}
