export const CHART_TOOLTIP_PROPS = {
  contentStyle: {
    backgroundColor: '#0f172a',
    border: '1px solid #334155',
    borderRadius: 8,
    color: '#f8fafc',
    fontSize: 12
  },
  labelStyle: {
    color: '#cbd5e1',
    fontWeight: 600,
    marginBottom: 4
  },
  itemStyle: {
    color: '#f8fafc',
    fontWeight: 600
  },
  cursor: {
    fill: 'rgba(148, 163, 184, 0.12)',
    stroke: '#334155'
  },
  formatter: (value: any) => {
    const n = Number(value);
    if (Number.isNaN(n)) return value;
    return Number.isInteger(n) ? String(n) : n.toFixed(2);
  }
};
