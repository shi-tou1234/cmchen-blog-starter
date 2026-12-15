/**
 * ECharts 按需注册（只打包地图 + Geo + Tooltip + Canvas 渲染器），
 * 由 TravelMap.astro 在需要画地图时动态 import，避免进入首屏包。
 */
import * as echarts from 'echarts/core';
import { MapChart } from 'echarts/charts';
import { GeoComponent, TooltipComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';

echarts.use([MapChart, GeoComponent, TooltipComponent, CanvasRenderer]);

export { echarts };
