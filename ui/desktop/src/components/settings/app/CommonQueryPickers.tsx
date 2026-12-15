import { useEffect, useMemo, useState } from 'react';
import { useIntl } from '../../../i18n';
import { selectNativeText } from '../../../utils/nativeLocalization';
import { Select, settingsSelectComponents } from '../../ui/Select';

// The geocoder cannot search a single character. Keep these suggestions offline.
const cityNames = `
北京 上海 广州 深圳 杭州 成都 重庆 天津
石家庄 唐山 秦皇岛 邯郸 邢台 保定 张家口 承德 沧州 廊坊 衡水
太原 大同 阳泉 长治 晋城 朔州 晋中 运城 忻州 临汾 吕梁
呼和浩特 包头 乌海 赤峰 通辽 鄂尔多斯 呼伦贝尔 巴彦淖尔 乌兰察布
沈阳 大连 鞍山 抚顺 本溪 丹东 锦州 营口 阜新 辽阳 盘锦 铁岭 朝阳 葫芦岛
长春 吉林市 四平 辽源 通化 白山 松原 白城 延吉
哈尔滨 齐齐哈尔 鸡西 鹤岗 双鸭山 大庆 伊春 佳木斯 七台河 牡丹江 黑河 绥化
南京 无锡 徐州 常州 苏州 南通 连云港 淮安 盐城 扬州 镇江 泰州 宿迁
宁波 温州 嘉兴 湖州 绍兴 金华 衢州 舟山 台州 丽水 义乌
合肥 芜湖 蚌埠 淮南 马鞍山 淮北 铜陵 安庆 黄山 滁州 阜阳 宿州 六安 亳州 池州 宣城
福州 厦门 莆田 三明 泉州 漳州 南平 龙岩 宁德
南昌 景德镇 萍乡 九江 新余 鹰潭 赣州 吉安 宜春 抚州 上饶
济南 青岛 淄博 枣庄 东营 烟台 潍坊 济宁 泰安 威海 日照 临沂 德州 聊城 滨州 菏泽
郑州 开封 洛阳 平顶山 安阳 鹤壁 新乡 焦作 濮阳 许昌 漯河 三门峡 南阳 商丘 信阳 周口 驻马店
武汉 黄石 十堰 宜昌 襄阳 鄂州 荆门 孝感 荆州 黄冈 咸宁 随州 恩施
长沙 株洲 湘潭 衡阳 邵阳 岳阳 常德 张家界 益阳 郴州 永州 怀化 娄底 吉首
珠海 汕头 佛山 韶关 湛江 肇庆 江门 茂名 惠州 梅州 汕尾 河源 阳江 清远 东莞 中山 潮州 揭阳 云浮
南宁 柳州 桂林 梧州 北海 防城港 钦州 贵港 玉林 百色 贺州 河池 来宾 崇左
海口 三亚 三沙 儋州
自贡 攀枝花 泸州 德阳 绵阳 广元 遂宁 内江 乐山 南充 眉山 宜宾 广安 达州 雅安 巴中 资阳 西昌
贵阳 六盘水 遵义 安顺 毕节 铜仁 凯里 都匀 兴义
昆明 曲靖 玉溪 保山 昭通 丽江 普洱 临沧 大理 景洪
拉萨 日喀则 昌都 林芝 山南 那曲
西安 铜川 宝鸡 咸阳 渭南 延安 汉中 榆林 安康 商洛
兰州 嘉峪关 金昌 白银 天水 武威 张掖 平凉 酒泉 庆阳 定西 陇南
西宁 海东 银川 石嘴山 吴忠 固原 中卫
乌鲁木齐 克拉玛依 吐鲁番 哈密 喀什 伊宁 库尔勒 阿克苏 和田
`
  .trim()
  .split(/\s+/);

type City = { default_city: string; country_code: string };
type Place = {
  name: string;
  country_code: string;
  country?: string;
  admin1?: string;
  feature_code?: string;
  population?: number;
};

function isCity(place: Place) {
  return /^PPL(C|A[1-5]?)$/.test(place.feature_code ?? '');
}

async function findPlaces(name: string, language: string, signal: AbortSignal): Promise<Place[]> {
  const params = new URLSearchParams({ name, count: '20', language, format: 'json' });
  const response = await fetch('https://geocoding-api.open-meteo.com/v1/search?' + params, {
    signal,
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
  });
  if (!response.ok) throw new Error('City search failed');
  const data = await response.json();
  if (data.error) throw new Error('Invalid query');
  const results = data.results ?? [];
  if (!Array.isArray(results)) throw new Error('Invalid location response');
  const places: Place[] = results.filter(
    (p) =>
      typeof p?.name === 'string' &&
      p.name.trim() &&
      /^[A-Z]{2}$/.test(p.country_code) &&
      (p.admin1 == null || typeof p.admin1 === 'string') &&
      (p.country == null || typeof p.country === 'string')
  );
  return places;
}

async function searchCities(query: string, language: string, signal: AbortSignal) {
  const places = await findPlaces(query, language, signal);
  // Two-character searches can match only smaller settlements without the municipal suffix.
  if (
    /^\p{Script=Han}{2,119}$/u.test(query) &&
    !/[市县縣区區省镇鎮村]$/u.test(query) &&
    !places.some((p) => isCity(p) && (p.name === query || p.name === query + '市'))
  ) {
    const extra = await findPlaces(query + '市', language, signal).catch(() => null);
    if (!extra && !places.length) throw new Error('City search failed');
    for (const p of extra ?? []) {
      if (
        isCity(p) &&
        !places.some(
          (o) => o.name === p.name && o.admin1 === p.admin1 && o.country_code === p.country_code
        )
      )
        places.push(p);
    }
  }
  const rank = (p: Place) =>
    Number(isCity(p)) * 2 + Number(p.name === query || p.name === query + '市');
  places.sort((a, b) => rank(b) - rank(a) || (b.population ?? 0) - (a.population ?? 0));
  return choices(places);
}

function choices(places: Place[]) {
  const options = new Map<string, City & { label: string; value: string }>();
  for (const place of places) {
    const { name, country_code, admin1, country } = place;
    const duplicate = places.some(
      (other) => other !== place && other.name === name && other.country_code === country_code
    );
    const city = duplicate && admin1 ? name + ', ' + admin1 : name;
    if (city.length > 120) continue;
    const value = city + ':' + country_code;
    options.set(value, {
      value,
      default_city: city,
      country_code,
      label: [...new Set([name, admin1, country || country_code].filter(Boolean))].join(' · '),
    });
  }
  return [...options.values()];
}

export function CityPicker({
  city,
  disabled,
  onChange,
}: {
  city: City;
  disabled: boolean;
  onChange: (city: City) => void;
}) {
  const { locale } = useIntl();
  const t = (en: string, cn: string, tw: string) => selectNativeText(locale, en, cn, tw);
  const [input, setInput] = useState('');
  const [result, setResult] = useState<{
    query: string;
    options: ReturnType<typeof choices> | null;
  }>();
  const query = disabled ? '' : input.trim();
  const length = Array.from(query).length;
  const search = length >= 2 && length <= 120;
  useEffect(() => {
    setResult(undefined);
    if (!search) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const options = await searchCities(
          query,
          locale.split('-')[0],
          AbortSignal.any([controller.signal, AbortSignal.timeout(8000)])
        );
        if (!controller.signal.aborted) setResult({ query, options });
      } catch {
        if (!controller.signal.aborted) setResult({ query, options: null });
      }
    }, 350);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, search, locale]);
  const match = result?.query === query ? result : undefined;
  const regions = useMemo(() => new Intl.DisplayNames([locale], { type: 'region' }), [locale]);
  const item = (name: string, code: string) => ({
    label: [name, code && regions.of(code)].filter(Boolean).join(' · '),
    value: name + ':' + code,
    default_city: name,
    country_code: code,
  });
  const current = city.default_city ? item(city.default_city, city.country_code) : null;
  const suggestions = [
    ...(current ? [current] : []),
    ...[
      t('Beijing', '北京', '北京'),
      t('Shanghai', '上海', '上海'),
      t('Guangzhou', '广州', '廣州'),
      t('Shenzhen', '深圳', '深圳'),
      t('Hangzhou', '杭州', '杭州'),
      t('Chengdu', '成都', '成都'),
    ]
      .map((name) => item(name, 'CN'))
      .filter((x) => x.value !== current?.value),
  ];
  const local = () => {
    const contains = (name: string) => name.toLocaleLowerCase().includes(query.toLocaleLowerCase());
    const items = suggestions.filter((entry) => entry.default_city && contains(entry.default_city));
    for (const name of cityNames.filter(contains)) {
      if (!items.some((entry) => entry.default_city === name)) items.push(item(name, 'CN'));
    }
    return items.sort(
      (a, b) => Number(b.default_city.startsWith(query)) - Number(a.default_city.startsWith(query))
    );
  };
  const [open, setOpen] = useState(false);
  const label = t('Default city', '默认城市', '預設城市');
  return (
    <Select
      aria-label={label}
      components={settingsSelectComponents}
      classNamePrefix="settings-select"
      menuPlacement="auto"
      maxMenuHeight={196}
      minMenuHeight={80}
      menuShouldScrollIntoView
      isClearable={false}
      onMenuOpen={() => setOpen(true)}
      onMenuClose={() => setOpen(false)}
      controlShouldRenderValue={!open}
      isDisabled={disabled}
      tabSelectsValue={false}
      placeholder={t('Search for a city', '搜索城市', '搜尋城市')}
      value={current}
      onInputChange={(text) => setInput(Array.from(text).slice(0, 120).join(''))}
      options={!query ? suggestions : length === 1 ? local() : (match?.options ?? [])}
      filterOption={null}
      isLoading={search && !match}
      loadingMessage={() => t('Searching…', '搜索中…', '搜尋中…')}
      noOptionsMessage={() =>
        !search
          ? t('Type more to search online', '继续输入以在线搜索', '繼續輸入以線上搜尋')
          : match?.options === null
            ? t('Search failed. Try again.', '搜索失败，请重试', '搜尋失敗，請重試')
            : t(
                'No matches. Try another name.',
                '未找到城市，试试其他名称',
                '找不到城市，請試試其他名稱'
              )
      }
      onChange={(option) => {
        const selected = option as City | null;
        onChange({
          default_city: selected?.default_city ?? '',
          country_code: selected?.country_code ?? '',
        });
      }}
    />
  );
}

const zones = (
  Intl as typeof Intl & { supportedValuesOf(key: 'timeZone'): string[] }
).supportedValuesOf('timeZone');

export function ZonePicker({
  value,
  disabled,
  onChange,
}: {
  value: string;
  disabled: boolean;
  onChange: (zone: string) => void;
}) {
  const { locale } = useIntl();
  const system = selectNativeText(locale, 'System default', '跟随系统', '跟隨系統');
  const [open, setOpen] = useState(false);
  const option = useMemo(() => {
    const cache = new Map<string, string>();
    const date = new Date();
    return (zone: string) => {
      if (!zone) return { value: '', label: system };
      let label = cache.get(zone);
      if (!label) {
        const name = new Intl.DateTimeFormat(locale, {
          timeZone: zone,
          timeZoneName: 'longGeneric',
        })
          .formatToParts(date)
          .find((p) => p.type === 'timeZoneName')?.value;
        label = name && name !== zone ? name + ' · ' + zone : zone;
        cache.set(zone, label);
      }
      return { value: zone, label };
    };
  }, [locale, system]);
  const options = useMemo(
    () => (open ? [...new Set([value, '', 'UTC', ...zones])].map(option) : []),
    [open, value, option]
  );
  return (
    <Select
      components={settingsSelectComponents}
      classNamePrefix="settings-select"
      menuPlacement="auto"
      minMenuHeight={80}
      maxMenuHeight={196}
      menuShouldScrollIntoView
      isDisabled={disabled}
      tabSelectsValue={false}
      onMenuOpen={() => setOpen(true)}
      onMenuClose={() => setOpen(false)}
      controlShouldRenderValue={!open}
      placeholder={selectNativeText(locale, 'Search time zones', '搜索时区', '搜尋時區')}
      noOptionsMessage={() => selectNativeText(locale, 'No matches', '没有匹配项', '沒有符合項目')}
      value={option(value)}
      options={options}
      onChange={(selected) => {
        if (selected) onChange((selected as { value: string }).value);
      }}
      aria-label={selectNativeText(locale, 'Display time zone', '显示时区', '顯示時區')}
    />
  );
}
