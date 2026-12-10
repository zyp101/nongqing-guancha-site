/* 物候期：全国/省/市/县主要农作物当前物候期，以 KPI 卡片展示并联动左侧地图。
   物候期为“省级农事历 + 行政区纬度”推算的参考值，不是遥感反演，也不代表作物分类掩膜结果。 */
(function () {
  "use strict";
  if (window.__NQ_PHENO_LOADED__) return;
  window.__NQ_PHENO_LOADED__ = true;

  var PROV_NAMES = {
    "11": "北京市", "12": "天津市", "13": "河北省", "14": "山西省", "15": "内蒙古自治区",
    "21": "辽宁省", "22": "吉林省", "23": "黑龙江省",
    "31": "上海市", "32": "江苏省", "33": "浙江省", "34": "安徽省", "35": "福建省",
    "36": "江西省", "37": "山东省",
    "41": "河南省", "42": "湖北省", "43": "湖南省", "44": "广东省",
    "45": "广西壮族自治区", "46": "海南省",
    "50": "重庆市", "51": "四川省", "52": "贵州省", "53": "云南省", "54": "西藏自治区",
    "61": "陕西省", "62": "甘肃省", "63": "青海省", "64": "宁夏回族自治区",
    "65": "新疆维吾尔自治区", "71": "台湾省", "81": "香港特别行政区", "82": "澳门特别行政区"
  };

  var PROV_CENTER = {
    "11": 39.9042, "12": 39.3434, "13": 38.0428, "14": 37.8570, "15": 44.0,
    "21": 41.8057, "22": 43.8171, "23": 47.5,
    "31": 31.2304, "32": 33.0, "33": 29.1852, "34": 31.86, "35": 26.08,
    "36": 27.6, "37": 36.65,
    "41": 33.8823, "42": 30.9754, "43": 28.19, "44": 23.13, "45": 23.8,
    "46": 19.2,
    "50": 29.5630, "51": 30.65, "52": 26.6, "53": 25.0, "54": 31.0,
    "61": 34.34, "62": 36.06, "63": 35.6, "64": 37.3, "65": 41.0,
    "71": 23.7, "81": 22.3193, "82": 22.1987
  };

  var PROV_CROPS = {
    "11": ["冬小麦", "夏玉米", "春玉米", "大豆", "花生", "马铃薯", "甘薯", "谷子", "苹果", "梨", "桃", "葡萄", "设施蔬菜", "蔬菜"],
    "12": ["冬小麦", "夏玉米", "水稻", "大豆", "棉花", "花生", "马铃薯", "甘薯", "谷子", "高粱", "苹果", "梨", "葡萄", "设施蔬菜"],
    "13": ["冬小麦", "夏玉米", "春玉米", "大豆", "花生", "棉花", "马铃薯", "甘薯", "谷子", "高粱", "苹果", "梨", "桃", "葡萄", "红枣", "核桃", "设施蔬菜"],
    "14": ["冬小麦", "春玉米", "夏玉米", "谷子", "高粱", "大豆", "马铃薯", "甘薯", "燕麦", "荞麦", "油菜", "苹果", "梨", "红枣", "核桃", "中药材"],
    "15": ["春小麦", "春玉米", "大豆", "马铃薯", "燕麦", "荞麦", "谷子", "高粱", "向日葵", "甜菜", "油菜", "亚麻", "中药材"],
    "21": ["春玉米", "水稻", "大豆", "花生", "马铃薯", "甘薯", "高粱", "谷子", "苹果", "梨", "葡萄", "桃", "设施蔬菜", "中药材"],
    "22": ["春玉米", "水稻", "大豆", "高粱", "谷子", "马铃薯", "向日葵", "花生", "人参", "中药材", "蔬菜"],
    "23": ["春玉米", "水稻", "大豆", "春小麦", "马铃薯", "甜菜", "亚麻", "向日葵", "高粱", "谷子", "燕麦", "蔬菜"],
    "31": ["水稻", "冬小麦", "油菜", "蔬菜", "西甜瓜", "草莓", "花卉", "食用菌"],
    "32": ["水稻", "冬小麦", "油菜", "棉花", "大豆", "夏玉米", "花生", "马铃薯", "甘薯", "蔬菜", "草莓", "茶叶", "梨", "桃", "葡萄", "食用菌"],
    "33": ["水稻", "早稻", "晚稻", "油菜", "茶叶", "柑橘", "杨梅", "枇杷", "桃", "梨", "葡萄", "蔬菜", "食用菌", "花卉"],
    "34": ["冬小麦", "水稻", "油菜", "夏玉米", "大豆", "棉花", "花生", "马铃薯", "甘薯", "茶叶", "梨", "桃", "葡萄", "蔬菜", "中药材"],
    "35": ["水稻", "早稻", "晚稻", "茶叶", "柑橘", "甘蔗", "烤烟", "花生", "大豆", "甘薯", "马铃薯", "荔枝", "龙眼", "香蕉", "枇杷", "食用菌", "蔬菜"],
    "36": ["水稻", "早稻", "晚稻", "油菜", "柑橘", "茶叶", "油茶", "花生", "大豆", "甘薯", "棉花", "烤烟", "蔬菜", "中药材"],
    "37": ["冬小麦", "夏玉米", "春玉米", "花生", "棉花", "大豆", "马铃薯", "甘薯", "谷子", "高粱", "苹果", "梨", "桃", "葡萄", "樱桃", "设施蔬菜", "中药材"],
    "41": ["冬小麦", "夏玉米", "花生", "油菜", "大豆", "棉花", "水稻", "马铃薯", "甘薯", "谷子", "高粱", "苹果", "梨", "桃", "葡萄", "设施蔬菜", "中药材"],
    "42": ["水稻", "油菜", "冬小麦", "柑橘", "茶叶", "棉花", "大豆", "夏玉米", "花生", "马铃薯", "甘薯", "莲藕", "蔬菜", "中药材"],
    "43": ["水稻", "早稻", "晚稻", "油菜", "柑橘", "茶叶", "油茶", "棉花", "大豆", "夏玉米", "花生", "马铃薯", "甘薯", "烤烟", "蔬菜"],
    "44": ["水稻", "早稻", "晚稻", "甘蔗", "柑橘", "荔枝", "龙眼", "香蕉", "菠萝", "芒果", "茶叶", "花生", "大豆", "甘薯", "马铃薯", "蔬菜", "花卉"],
    "45": ["水稻", "早稻", "晚稻", "甘蔗", "柑橘", "荔枝", "龙眼", "香蕉", "芒果", "菠萝", "木薯", "夏玉米", "大豆", "花生", "甘薯", "烤烟", "蔬菜"],
    "46": ["水稻", "早稻", "晚稻", "甘蔗", "香蕉", "芒果", "荔枝", "龙眼", "菠萝", "椰子", "橡胶", "槟榔", "冬季瓜菜", "热带水果", "花卉"],
    "50": ["水稻", "夏玉米", "油菜", "柑橘", "茶叶", "大豆", "马铃薯", "甘薯", "花生", "烤烟", "中药材", "蔬菜"],
    "51": ["水稻", "夏玉米", "油菜", "柑橘", "茶叶", "大豆", "马铃薯", "甘薯", "花生", "烤烟", "中药材", "猕猴桃", "梨", "桃", "蔬菜"],
    "52": ["水稻", "夏玉米", "油菜", "烤烟", "茶叶", "马铃薯", "大豆", "甘薯", "柑橘", "中药材", "薏仁", "蔬菜"],
    "53": ["水稻", "夏玉米", "油菜", "烤烟", "茶叶", "甘蔗", "马铃薯", "大豆", "柑橘", "香蕉", "咖啡", "花卉", "中药材", "蔬菜"],
    "54": ["青稞", "冬小麦", "春小麦", "油菜", "马铃薯", "燕麦", "荞麦", "豌豆", "蚕豆", "蔬菜"],
    "61": ["冬小麦", "夏玉米", "春玉米", "油菜", "苹果", "梨", "桃", "葡萄", "猕猴桃", "红枣", "核桃", "马铃薯", "大豆", "谷子", "中药材"],
    "62": ["春小麦", "冬小麦", "夏玉米", "马铃薯", "油菜", "玉米制种", "大豆", "谷子", "高粱", "苹果", "梨", "枸杞", "中药材", "蔬菜"],
    "63": ["青稞", "春小麦", "油菜", "马铃薯", "燕麦", "豌豆", "蚕豆", "蔬菜"],
    "64": ["春小麦", "夏玉米", "水稻", "马铃薯", "油菜", "枸杞", "苹果", "梨", "葡萄", "红枣", "大豆", "蔬菜"],
    "65": ["棉花", "春小麦", "冬小麦", "夏玉米", "春玉米", "水稻", "马铃薯", "油菜", "向日葵", "甜菜", "苹果", "梨", "葡萄", "红枣", "核桃", "枸杞", "番茄", "蔬菜"],
    "71": ["水稻", "早稻", "晚稻", "甘蔗", "柑橘", "茶叶", "香蕉", "菠萝", "芒果", "荔枝", "龙眼", "蔬菜", "花卉"],
    "81": ["蔬菜", "花卉", "水稻"],
    "82": ["蔬菜", "花卉", "水稻"]
  };

  // [baseLat, daysPerDegreeLat, stages: [name, startMonth, startDay, endMonth, endDay]]
  // 日期窗口为常年农事历，按纬度每偏 1 度平移 daysPerDegree 天；仅作物物候参考，不是遥感反演。
  var CAL = {
    "冬小麦": [35, 2.0, [
      ["播种期", 10, 1, 10, 20], ["出苗期", 10, 21, 11, 10], ["分蘖期", 11, 11, 12, 20],
      ["越冬期", 12, 21, 2, 20], ["返青期", 2, 21, 3, 15], ["拔节期", 3, 16, 4, 10],
      ["抽穗期", 4, 11, 4, 30], ["灌浆期", 5, 1, 5, 25], ["成熟期", 5, 26, 6, 15],
      ["非生长期", 6, 16, 9, 30]
    ]],
    "春小麦": [40, 1.5, [
      ["播种期", 3, 20, 4, 10], ["出苗期", 4, 11, 5, 5], ["分蘖期", 5, 6, 6, 10],
      ["拔节期", 6, 11, 7, 5], ["抽穗期", 7, 6, 7, 25], ["灌浆期", 7, 26, 8, 20],
      ["成熟期", 8, 21, 9, 10], ["非生长期", 9, 11, 3, 19]
    ]],
    "水稻": [30, 1.0, [
      ["播种期", 4, 1, 4, 30], ["育秧期", 5, 1, 5, 31], ["移栽期", 6, 1, 6, 20],
      ["分蘖期", 6, 21, 7, 31], ["拔节期", 8, 1, 8, 20], ["抽穗期", 8, 21, 9, 10],
      ["灌浆期", 9, 11, 10, 10], ["成熟期", 10, 11, 11, 10], ["非生长期", 11, 11, 3, 31]
    ]],
    "晚稻": [23, 1.0, [
      ["播种期", 6, 1, 6, 20], ["育秧期", 6, 21, 7, 10], ["移栽期", 7, 11, 7, 31],
      ["分蘖期", 8, 1, 8, 31], ["抽穗期", 9, 1, 9, 20], ["灌浆期", 9, 21, 10, 15],
      ["成熟期", 10, 16, 11, 20], ["非生长期", 11, 21, 5, 31]
    ]],
    "夏玉米": [35, 1.5, [
      ["播种期", 6, 1, 6, 20], ["出苗期", 6, 21, 7, 5], ["拔节期", 7, 6, 7, 31],
      ["抽穗期", 8, 1, 8, 15], ["灌浆期", 8, 16, 9, 10], ["成熟期", 9, 11, 10, 10],
      ["非生长期", 10, 11, 5, 31]
    ]],
    "春玉米": [40, 1.5, [
      ["播种期", 4, 20, 5, 10], ["出苗期", 5, 11, 5, 31], ["拔节期", 6, 1, 6, 30],
      ["抽穗期", 7, 1, 7, 20], ["灌浆期", 7, 21, 8, 20], ["成熟期", 8, 21, 9, 20],
      ["非生长期", 9, 21, 4, 19]
    ]],
    "大豆": [40, 1.5, [
      ["播种期", 5, 1, 5, 20], ["出苗期", 5, 21, 6, 10], ["分枝期", 6, 11, 7, 10],
      ["开花期", 7, 11, 7, 31], ["结荚期", 8, 1, 8, 20], ["鼓粒期", 8, 21, 9, 10],
      ["成熟期", 9, 11, 10, 5], ["非生长期", 10, 6, 4, 30]
    ]],
    "油菜": [30, 2.0, [
      ["播种期", 9, 20, 10, 10], ["出苗期", 10, 11, 10, 31], ["苗期", 11, 1, 12, 20],
      ["越冬期", 12, 21, 2, 10], ["抽薹期", 2, 11, 3, 10], ["开花期", 3, 11, 4, 10],
      ["结荚期", 4, 11, 5, 10], ["成熟期", 5, 11, 6, 10], ["非生长期", 6, 11, 9, 19]
    ]],
    "棉花": [33, 2.0, [
      ["播种期", 4, 10, 4, 30], ["出苗期", 5, 1, 5, 20], ["现蕾期", 5, 21, 6, 20],
      ["开花期", 6, 21, 7, 31], ["结铃期", 8, 1, 8, 31], ["吐絮期", 9, 1, 10, 31],
      ["采收期", 11, 1, 12, 10], ["非生长期", 12, 11, 4, 9]
    ]],
    "花生": [35, 1.5, [
      ["播种期", 4, 20, 5, 10], ["出苗期", 5, 11, 5, 31], ["开花期", 6, 1, 6, 30],
      ["结荚期", 7, 1, 8, 10], ["饱果期", 8, 11, 9, 10], ["成熟期", 9, 11, 10, 10],
      ["非生长期", 10, 11, 4, 19]
    ]],
    "马铃薯": [35, 1.5, [
      ["播种期", 3, 1, 3, 31], ["出苗期", 4, 1, 4, 20], ["现蕾期", 4, 21, 5, 10],
      ["开花期", 5, 11, 5, 31], ["结薯期", 6, 1, 6, 30], ["成熟期", 7, 1, 8, 10],
      ["非生长期", 8, 11, 2, 28]
    ]],
    "冬马铃薯": [23, 1.0, [
      ["播种期", 10, 20, 11, 10], ["出苗期", 11, 11, 11, 30], ["现蕾期", 12, 1, 12, 31],
      ["开花期", 1, 1, 1, 31], ["结薯期", 2, 1, 3, 31], ["成熟期", 4, 1, 4, 30],
      ["非生长期", 5, 1, 10, 19]
    ]],
    "甘蔗": [22, 1.0, [
      ["萌芽期", 2, 1, 3, 31], ["分蘖期", 4, 1, 5, 31], ["伸长期", 6, 1, 9, 30],
      ["成熟期", 10, 1, 12, 31], ["榨季", 1, 1, 4, 30]
    ]],
    "柑橘": [25, 1.0, [
      ["春梢期", 2, 1, 3, 31], ["开花期", 4, 1, 4, 30], ["坐果期", 5, 1, 5, 31],
      ["果实膨大期", 6, 1, 9, 30], ["转色期", 10, 1, 11, 15], ["成熟采收期", 11, 16, 1, 31]
    ]],
    "苹果": [35, 1.0, [
      ["萌芽期", 3, 1, 3, 31], ["开花期", 4, 1, 4, 30], ["坐果期", 5, 1, 5, 31],
      ["果实膨大期", 6, 1, 8, 31], ["成熟期", 9, 1, 10, 31], ["落叶休眠期", 11, 1, 2, 28]
    ]],
    "茶叶": [30, 1.0, [
      ["春茶期", 3, 1, 5, 10], ["夏茶期", 5, 11, 7, 10], ["秋茶期", 7, 11, 9, 30],
      ["休眠期", 10, 1, 2, 28]
    ]],
    "烤烟": [27, 1.0, [
      ["播种期", 1, 1, 2, 28], ["育苗期", 3, 1, 3, 31], ["移栽期", 4, 1, 4, 30],
      ["团棵期", 5, 1, 5, 31], ["旺长期", 6, 1, 6, 30], ["现蕾期", 7, 1, 7, 31],
      ["采收烘烤期", 8, 1, 9, 30], ["非生长期", 10, 1, 12, 31]
    ]],
    "青稞": [32, 1.5, [
      ["播种期", 4, 1, 4, 30], ["出苗期", 5, 1, 5, 31], ["分蘖期", 6, 1, 6, 30],
      ["拔节期", 7, 1, 7, 20], ["抽穗期", 7, 21, 8, 10], ["灌浆期", 8, 11, 9, 10],
      ["成熟期", 9, 11, 10, 10], ["非生长期", 10, 11, 3, 31]
    ]],
    "设施蔬菜": [30, 0.0, [
      ["采收期", 10, 1, 3, 31], ["育苗期", 4, 1, 5, 31], ["休棚期", 6, 1, 9, 30]
    ]],
    "冬季瓜菜": [20, 1.0, [
      ["播种期", 9, 1, 9, 30], ["育苗期", 10, 1, 10, 31], ["定植期", 11, 1, 11, 20],
      ["生长期", 11, 21, 12, 31], ["采收期", 1, 1, 3, 31], ["非生长期", 4, 1, 8, 31]
    ]],
    "热带水果": [20, 1.0, [
      ["开花期", 2, 1, 3, 31], ["坐果期", 4, 1, 5, 31], ["果实膨大期", 6, 1, 9, 30],
      ["成熟采收期", 10, 1, 1, 31]
    ]],
    "花卉": [25, 0.5, [
      ["育苗期", 1, 1, 3, 31], ["定植期", 4, 1, 5, 31], ["生长期", 6, 1, 9, 30],
      ["采收期", 10, 1, 12, 31]
    ]],
    "杂粮": [38, 1.5, [
      ["播种期", 5, 1, 5, 31], ["出苗期", 6, 1, 6, 20], ["拔节期", 6, 21, 7, 20],
      ["抽穗期", 7, 21, 8, 10], ["灌浆期", 8, 11, 9, 10], ["成熟期", 9, 11, 10, 10],
      ["非生长期", 10, 11, 4, 30]
    ]]
  };

  // 扩展作物农事历：覆盖主粮、油料、棉麻、薯类、杂粮、果树、热带作物与区域性特产。
  CAL["早稻"] = [25, 1.0, [
    ["播种期", 3, 10, 3, 31], ["育秧期", 4, 1, 4, 20], ["移栽期", 4, 21, 5, 10],
    ["分蘖期", 5, 11, 6, 10], ["抽穗期", 6, 11, 6, 30], ["灌浆期", 7, 1, 7, 15],
    ["成熟期", 7, 16, 8, 5], ["非生长期", 8, 6, 3, 9]
  ]];
  CAL["中稻"] = [30, 1.0, [
    ["播种期", 4, 10, 4, 30], ["育秧期", 5, 1, 5, 31], ["移栽期", 6, 1, 6, 20],
    ["分蘖期", 6, 21, 7, 31], ["拔节期", 8, 1, 8, 20], ["抽穗期", 8, 21, 9, 10],
    ["灌浆期", 9, 11, 10, 10], ["成熟期", 10, 11, 11, 10], ["非生长期", 11, 11, 4, 9]
  ]];
  CAL["荞麦"] = [35, 1.5, [
    ["播种期", 6, 20, 7, 10], ["出苗期", 7, 11, 7, 25], ["开花期", 7, 26, 8, 20],
    ["灌浆期", 8, 21, 9, 10], ["成熟期", 9, 11, 10, 10], ["非生长期", 10, 11, 6, 19]
  ]];
  CAL["向日葵"] = [40, 1.5, [
    ["播种期", 4, 20, 5, 10], ["出苗期", 5, 11, 5, 31], ["现蕾期", 6, 1, 6, 30],
    ["开花期", 7, 1, 7, 31], ["灌浆期", 8, 1, 8, 31], ["成熟期", 9, 1, 9, 30],
    ["非生长期", 10, 1, 4, 19]
  ]];
  CAL["甜菜"] = [40, 1.5, [
    ["播种期", 4, 1, 4, 30], ["出苗期", 5, 1, 5, 31], ["叶丛期", 6, 1, 7, 31],
    ["块根膨大期", 8, 1, 9, 30], ["成熟期", 10, 1, 10, 31], ["非生长期", 11, 1, 3, 31]
  ]];
  CAL["亚麻"] = [40, 1.5, [
    ["播种期", 4, 1, 4, 30], ["出苗期", 5, 1, 5, 31], ["快速生长期", 6, 1, 6, 30],
    ["开花期", 7, 1, 7, 20], ["成熟期", 7, 21, 8, 20], ["非生长期", 8, 21, 3, 31]
  ]];
  CAL["甘薯"] = [30, 1.5, [
    ["育苗期", 3, 1, 4, 10], ["栽插期", 4, 11, 5, 10], ["分枝期", 5, 11, 6, 30],
    ["块根膨大期", 7, 1, 9, 10], ["成熟期", 9, 11, 10, 31], ["非生长期", 11, 1, 2, 28]
  ]];
  CAL["樱桃"] = [35, 1.0, [
    ["萌芽期", 3, 1, 3, 20], ["开花期", 3, 21, 4, 10], ["坐果期", 4, 11, 4, 30],
    ["果实膨大期", 5, 1, 5, 20], ["成熟期", 5, 21, 6, 10], ["休眠期", 6, 11, 2, 28]
  ]];
  CAL["杨梅"] = [25, 1.0, [
    ["萌芽期", 2, 1, 2, 28], ["开花期", 3, 1, 3, 31], ["坐果期", 4, 1, 5, 10],
    ["果实膨大期", 5, 11, 6, 10], ["成熟期", 6, 11, 7, 10], ["休眠期", 7, 11, 1, 31]
  ]];
  CAL["枇杷"] = [25, 1.0, [
    ["春梢期", 2, 1, 4, 30], ["花芽分化期", 8, 1, 9, 30], ["开花期", 10, 1, 12, 31],
    ["坐果期", 1, 1, 2, 28], ["果实膨大期", 3, 1, 4, 30], ["成熟期", 5, 1, 5, 31],
    ["休眠期", 6, 1, 7, 31]
  ]];
  CAL["草莓"] = [30, 0.0, [
    ["育苗期", 6, 1, 8, 31], ["定植期", 9, 1, 9, 30], ["开花期", 10, 1, 11, 10],
    ["坐果期", 11, 11, 12, 10], ["采收期", 12, 11, 4, 30], ["非生长期", 5, 1, 5, 31]
  ]];
  CAL["西甜瓜"] = [30, 1.0, [
    ["播种期", 3, 1, 3, 31], ["育苗期", 4, 1, 4, 20], ["定植期", 4, 21, 5, 10],
    ["伸蔓期", 5, 11, 5, 31], ["开花期", 6, 1, 6, 20], ["坐果期", 6, 21, 7, 10],
    ["果实膨大期", 7, 11, 7, 31], ["成熟期", 8, 1, 8, 31], ["非生长期", 9, 1, 2, 28]
  ]];
  CAL["橡胶"] = [20, 0.0, [
    ["抽叶期", 3, 1, 4, 30], ["开花期", 5, 1, 5, 31], ["割胶期", 6, 1, 11, 30],
    ["休眠期", 12, 1, 2, 28]
  ]];
  CAL["咖啡"] = [20, 0.0, [
    ["开花期", 2, 1, 3, 31], ["坐果期", 4, 1, 9, 30], ["成熟采收期", 10, 1, 1, 31]
  ]];
  CAL["油茶"] = [26, 1.0, [
    ["春梢期", 2, 1, 4, 30], ["花芽分化期", 5, 1, 6, 30], ["果实膨大期", 7, 1, 9, 30],
    ["开花期", 10, 1, 12, 31], ["成熟采收期", 1, 1, 1, 31]
  ]];
  CAL["莲藕"] = [30, 1.0, [
    ["种植期", 3, 1, 3, 31], ["萌芽期", 4, 1, 4, 30], ["旺盛生长期", 5, 1, 7, 31],
    ["结藕期", 8, 1, 9, 30], ["采收期", 10, 1, 2, 28]
  ]];
  CAL["食用菌"] = [30, 0.0, [
    ["菌丝期", 1, 1, 3, 31], ["出菇期", 4, 1, 6, 30], ["采收期", 7, 1, 9, 30],
    ["休棚期", 10, 1, 12, 31]
  ]];
  CAL["人参"] = [42, 1.0, [
    ["出苗期", 4, 1, 5, 10], ["展叶期", 5, 11, 6, 10], ["开花期", 6, 11, 7, 10],
    ["结果期", 7, 11, 8, 10], ["根茎膨大期", 8, 11, 9, 30], ["枯萎休眠期", 10, 1, 3, 31]
  ]];
  CAL["中药材"] = [32, 1.0, [
    ["出苗期", 3, 1, 4, 30], ["生长期", 5, 1, 7, 31], ["开花期", 8, 1, 9, 10],
    ["采收期", 9, 11, 11, 30], ["休眠期", 12, 1, 2, 28]
  ]];
  CAL["蔬菜"] = [30, 0.0, [
    ["育苗期", 1, 1, 3, 31], ["定植期", 4, 1, 5, 31], ["生长期", 6, 1, 8, 31],
    ["采收期", 9, 1, 11, 30], ["休耕期", 12, 1, 12, 31]
  ]];

  // 同一农事历的作物别名，避免重复维护。
  CAL["番茄"] = CAL["蔬菜"];
  CAL["玉米制种"] = CAL["夏玉米"];
  CAL["梨"] = CAL["苹果"];
  CAL["桃"] = CAL["苹果"];
  CAL["葡萄"] = CAL["苹果"];
  CAL["核桃"] = CAL["苹果"];
  CAL["板栗"] = CAL["苹果"];
  CAL["红枣"] = CAL["苹果"];
  CAL["枸杞"] = CAL["苹果"];
  CAL["猕猴桃"] = CAL["苹果"];
  CAL["荔枝"] = CAL["热带水果"];
  CAL["龙眼"] = CAL["热带水果"];
  CAL["香蕉"] = CAL["热带水果"];
  CAL["菠萝"] = CAL["热带水果"];
  CAL["芒果"] = CAL["热带水果"];
  CAL["椰子"] = CAL["热带水果"];
  CAL["槟榔"] = CAL["热带水果"];
  CAL["谷子"] = CAL["杂粮"];
  CAL["高粱"] = CAL["杂粮"];
  CAL["燕麦"] = CAL["春小麦"];
  CAL["薏仁"] = CAL["水稻"];
  CAL["豌豆"] = CAL["大豆"];
  CAL["蚕豆"] = CAL["大豆"];
  CAL["木薯"] = CAL["甘薯"];

  var MONTH_DAYS = [0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  var LEAP = false; // 2026 非闰年；物候窗口按常年 365 天处理
  var NOW = new Date();
  var state = {
    selected: new Set(),
    centroids: null,
    viewKey: "",
    view: null,
    chips: [],
    chipsSig: "",
    baseData: null,
    highlightApplied: false,
    highlightSig: "",
    panel: null,
    timer: null,
    highlightTimer: null,
    highlightRetry: null,
    highlightRaf: 0,
    initTimer: null
  };

  function $(sel, root) { return (root || document).querySelector(sel); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]; }); }
  function parseColor(s) {
    if (!s) return null;
    var m = String(s).match(/^#([0-9a-f]{6})$/i);
    if (m) return { r: parseInt(m[1].slice(0, 2), 16), g: parseInt(m[1].slice(2, 4), 16), b: parseInt(m[1].slice(4, 6), 16) };
    m = String(s).match(/^rgba?\(([^)]+)\)/i);
    if (m) {
      var p = m[1].split(",");
      return { r: parseInt(p[0], 10), g: parseInt(p[1], 10), b: parseInt(p[2], 10) };
    }
    return null;
  }
  function blueTint(s, alpha) {
    var c = parseColor(s);
    if (!c) return "rgba(47,169,255,0.76)";
    var a = alpha == null ? 0.76 : alpha;
    var r = Math.round(c.r * (1 - a) + 47 * a);
    var g = Math.round(c.g * (1 - a) + 169 * a);
    var b = Math.round(c.b * (1 - a) + 255 * a);
    return "rgb(" + r + "," + g + "," + b + ")";
  }
  function pad(n) { return n < 10 ? "0" + n : "" + n; }
  function doy(month, day) {
    var d = day;
    for (var i = 1; i < month; i++) d += MONTH_DAYS[i] + (i === 2 && LEAP ? 1 : 0);
    return d;
  }
  function normDoy(d) { d = ((d - 1) % 365 + 365) % 365 + 1; return d; }
  function spanDays(a, b) { var n = b - a; if (n < 0) n += 365; return n + 1; }
  function containsDoy(dateDoy, startDoy, endDoy) {
    return startDoy <= endDoy
      ? (dateDoy >= startDoy && dateDoy <= endDoy)
      : (dateDoy >= startDoy || dateDoy <= endDoy);
  }

  function stageOf(crop, lat, date) {
    var c = CAL[crop];
    if (!c) return { stage: "—", progress: 0, active: false };
    var baseLat = c[0], dpd = c[1], stages = c[2];
    var shift = Math.round(((lat == null ? baseLat : lat) - baseLat) * dpd);
    var d = date || NOW;
    var dateDoy = doy(d.getMonth() + 1, d.getDate());
    var best = null;
    for (var i = 0; i < stages.length; i++) {
      var st = stages[i];
      var s = normDoy(doy(st[1], st[2]) + shift);
      var e = normDoy(doy(st[3], st[4]) + shift);
      if (containsDoy(dateDoy, s, e)) {
        if (!best || s > best.start) best = { stage: st[0], start: s, end: e };
      }
    }
    if (!best) return { stage: "非生长期", progress: 0, active: false };
    var len = spanDays(best.start, best.end);
    var pos = dateDoy - best.start; if (pos < 0) pos += 365;
    var progress = len > 0 ? Math.round(Math.max(0, Math.min(1, pos / len)) * 100) : 0;
    var active = ["非生长期", "休耕", "休棚", "休眠", "枯萎", "落叶"].every(function (k) {
      return best.stage.indexOf(k) < 0;
    });
    return { stage: best.stage, progress: progress, active: active };
  }

  function provOf(gb, fallback) {
    if (gb && gb.length >= 5) return gb.slice(3, 5);
    return fallback || "";
  }
  function latOf(gb, fallback) {
    var c = state.centroids && state.centroids[gb];
    if (c && c.lat != null) return c.lat;
    var p = provOf(gb, "");
    return PROV_CENTER[p] != null ? PROV_CENTER[p] : (fallback == null ? 35 : fallback);
  }
  function cropList(prov) {
    return (PROV_CROPS[prov] || ["冬小麦", "夏玉米"]).slice();
  }
  function findGbByName(name, level, prov) {
    if (!name) return "";
    if (level === "province") {
      for (var p in PROV_NAMES) {
        if (PROV_NAMES[p] === name) return "156" + p + "0000";
      }
    }
    if (!state.centroids) return "";
    for (var gb in state.centroids) {
      var r = state.centroids[gb];
      if (!r || r.name !== name) continue;
      if (level && r.level !== level) continue;
      if (prov && gb.slice(3, 5) !== prov) continue;
      return gb;
    }
    return "";
  }

  function getChartData() {
    if (!window.echarts) return null;
    var el = document.getElementById("map");
    if (!el) return null;
    var chart = echarts.getInstanceByDom(el);
    if (!chart) return null;
    var opt = chart.getOption() || {};
    var series = (opt.series || []).filter(function (s) { return s && s.type === "map" && s.id !== "pheno-overlay"; });
    var base = series[0];
    if (!base) return null;
    return { chart: chart, base: base, data: base.data || [] };
  }

  function crumbsInfo() {
    var crumbs = document.getElementById("crumbs");
    if (!crumbs) return null;
    var currentEl = crumbs.querySelector(".current");
    var current = currentEl ? currentEl.textContent.trim() : "全国";
    var buttons = crumbs.querySelectorAll(".crumb");
    var level = "country";
    if (current !== "全国") {
      if (buttons.length >= 3) level = "county";
      else if (buttons.length === 2) level = "city";
      else level = "province";
    }
    var provName = "";
    if (level === "province") provName = current;
    else if (level === "city" || level === "county") {
      var b = buttons[1];
      provName = b ? b.textContent.trim() : "";
    }
    return { level: level, name: current, buttons: buttons.length, provName: provName };
  }

  function provCodeByName(name) {
    if (!name) return "";
    for (var p in PROV_NAMES) {
      if (PROV_NAMES[p] === name) return p;
    }
    return "";
  }

  // 地图数据还没跟上时，仅凭面包屑先给出区域视图，让 KPI 面板零延迟跟随下钻。
  function crumbsView() {
    var ci = crumbsInfo();
    if (!ci) return null;
    // 父级省份优先从面包屑解析；解析不到时沿用上一级视图的省份（市/县下钻不换省）。
    var prov = provCodeByName(ci.provName);
    if (!prov && ci.level !== "country" && state.view && state.view.prov) prov = state.view.prov;
    var lat = PROV_CENTER[prov] != null ? PROV_CENTER[prov] : 35;
    return {
      level: ci.level, name: ci.name, gb: "", prov: prov, lat: lat,
      data: [], chart: null, base: null, crumbsOnly: true
    };
  }

  function getView() {
    var cd = getChartData();
    var ci = crumbsInfo();
    if (!ci) return null;
    var current = ci.name;
    if (!cd || !cd.data.length) return crumbsView();
    var d0 = cd.data[0];
    var dataProv = d0 && d0.gb ? provOf(d0.gb) : "";
    if (current === "全国") {
      // 面包屑回全国、地图还停在某省时，先用面包屑视图，等数据跟上再切回。
      var d0IsProv = d0 && provCodeByName(d0.name) !== "";
      if (d0IsProv && cd.data.length > 1) {
        return { level: "country", name: "全国", gb: "", prov: "", lat: 35, data: cd.data, chart: cd.chart, base: cd.base };
      }
      return crumbsView();
    }
    var level = ci.level;
    var wantProv = provCodeByName(ci.provName);
    // 当前名不是省份（市/县直达且面包屑丢了父级）时，按地图数据的省份兜底。
    if (level === "province" && !provCodeByName(current)) level = "city";
    if (!wantProv) wantProv = dataProv;
    if (!wantProv || dataProv !== wantProv) return crumbsView();
    if (level === "county" && !(cd.data.length === 1 && d0 && d0.name === current)) return crumbsView();
    var gb = "";
    if (level === "county") gb = d0.gb || "";
    else if (level === "province") gb = findGbByName(current, "province");
    else if (level === "city") gb = findGbByName(current, "city", dataProv);
    var prov = dataProv || wantProv;
    var lat = gb ? latOf(gb, PROV_CENTER[prov] != null ? PROV_CENTER[prov] : 35) : (PROV_CENTER[prov] != null ? PROV_CENTER[prov] : 35);
    return {
      level: level, name: current, gb: gb, prov: prov, lat: lat,
      data: cd.data, chart: cd.chart, base: cd.base
    };
  }

  function countryChips() {
    var stats = {};
    Object.keys(PROV_NAMES).forEach(function (p) {
      var lat = PROV_CENTER[p] == null ? 35 : PROV_CENTER[p];
      cropList(p).forEach(function (crop) {
        if (crop === "花卉") return;
        var st = stageOf(crop, lat, NOW);
        if (!st.active || st.stage.indexOf("休眠") >= 0) return;
        if (!stats[crop]) stats[crop] = { total: 0, stages: {} };
        stats[crop].total++;
        stats[crop].stages[st.stage] = (stats[crop].stages[st.stage] || 0) + 1;
      });
    });
    var arr = [];
    Object.keys(stats).forEach(function (crop) {
      var bestStage = "", bestN = 0;
      for (var s in stats[crop].stages) {
        if (stats[crop].stages[s] > bestN) { bestN = stats[crop].stages[s]; bestStage = s; }
      }
      if (bestStage) arr.push({ crop: crop, stage: bestStage, count: bestN, total: stats[crop].total, active: true });
    });
    arr.sort(function (a, b) { return b.count - a.count || b.total - a.total; });
    return arr.slice(0, 12);
  }

  function localChips(view) {
    var seen = {}, arr = [];
    cropList(view.prov).forEach(function (crop) {
      if (seen[crop]) return;
      seen[crop] = 1;
      var st = stageOf(crop, view.lat, NOW);
      arr.push({ crop: crop, stage: st.stage, progress: st.progress, active: st.active });
    });
    arr.sort(function (a, b) {
      if (a.active !== b.active) return a.active ? -1 : 1;
      return b.progress - a.progress;
    });
    return arr;
  }

  function keyOf(c) { return c.crop + "|" + c.stage; }

  function panelSlot(view) {
    var anchor = view && view.level === "country"
      ? document.getElementById("countryMetrics")
      : document.getElementById("maoKpis");
    if (!anchor || !anchor.parentNode) return null;
    return { parent: anchor.parentNode, before: anchor.nextSibling };
  }

  function placePanel(view) {
    if (!state.panel) return;
    var slot = panelSlot(view);
    if (!slot) return;
    if (state.panel.parentNode !== slot.parent || state.panel.nextSibling !== slot.before) {
      slot.parent.insertBefore(state.panel, slot.before);
    }
  }

  function ensurePanel(view) {
    if (state.panel) { placePanel(view); return state.panel; }
    var el = document.createElement("section");
    el.id = "phenoKpi";
    el.className = "pheno-kpi";
    el.innerHTML =
      '<div class="pk-head">' +
        '<div class="pk-title">物候期 <span id="pkRegion" class="pk-region">全国</span></div>' +
        '<div class="pk-sub">主要农作物 · 当前物候期（推算） · 点击卡片联动地图</div>' +
      '</div>' +
      '<div class="kpis kpi-strip pk-kpis" id="pkCrops"></div>' +
      '<div class="pk-foot" id="pkFoot"></div>';
    state.panel = el;
    el.addEventListener("click", function (ev) {
      var card = ev.target.closest ? ev.target.closest(".pk-kpi") : null;
      if (!card) return;
      var key = card.getAttribute("data-key");
      if (!key) return;
      var wasSelected = state.selected.has(key);
      if (wasSelected) state.selected.delete(key);
      else state.selected.add(key);
      // 只切换当前卡片的选中态，避免整组 KPI 重建造成点击迟滞。
      card.classList.toggle("active", !wasSelected);
      card.setAttribute("aria-pressed", !wasSelected ? "true" : "false");
      renderFoot();
      // 卡片选中态先绘制，地图重绘放到下一帧，点击反馈不再被 setOption 阻塞。
      cancelAnimationFrame(state.highlightRaf);
      state.highlightRaf = requestAnimationFrame(function () {
        state.highlightRaf = requestAnimationFrame(function () {
          state.highlightRaf = 0;
          applyHighlight(true);
        });
      });
    });
    placePanel(view);
    return el;
  }

  function levelLabel(level) {
    return level === "country" ? "全国" : (level === "province" ? "省级" : (level === "city" ? "市级" : "县级"));
  }

  function renderPanel() {
    if (!state.panel || !state.view) return;
    var region = document.getElementById("pkRegion");
    if (region) region.textContent = state.view.name;
  }

  function renderChips() {
    if (!state.panel || !state.view) return;
    var box = document.getElementById("pkCrops");
    if (!box) return;
    var chips = state.view.level === "country" ? countryChips() : localChips(state.view);
    state.chips = chips;
    var sig = state.view.level + "|" + chips.map(function (c) {
      return keyOf(c) + ":" + (c.count || 0) + ":" + (c.progress || 0) + ":" + (c.active ? 1 : 0);
    }).join("~");
    if (sig === state.chipsSig && box.children.length) {
      // 数据没变时只同步选中态，不重建整组按钮，避免点击后焦点和布局抖动。
      Array.prototype.forEach.call(box.querySelectorAll(".pk-kpi"), function (btn) {
        var on = state.selected.has(btn.getAttribute("data-key"));
        btn.classList.toggle("active", on);
        btn.setAttribute("aria-pressed", on ? "true" : "false");
      });
      return;
    }
    state.chipsSig = sig;
    if (!chips.length) {
      box.innerHTML = '<span class="pk-empty">当前区域暂无主要作物物候数据</span>';
      return;
    }
    box.innerHTML = chips.map(function (c) {
      var key = keyOf(c);
      var sel = state.selected.has(key);
      var meta = state.view.level === "country"
        ? (c.count + " 省")
        : (c.active ? (c.progress + "%") : "");
      return '<button type="button" class="kpi kpi-compact pk-kpi' + (sel ? " active" : "") + (c.active ? "" : " pk-idle") +
        '" data-key="' + esc(key) + '" aria-pressed="' + (sel ? "true" : "false") +
        '" title="' + esc(c.crop + " · " + c.stage + (state.view.level === "country" ? "（" + c.count + " 个省）" : "")) + '">' +
        '<span class="label">' + esc(c.crop) + '</span>' +
        '<span class="value">' + esc(c.stage) + '</span>' +
        '<span class="delta flat">' + esc(meta) + '</span>' +
        '</button>';
    }).join("");
  }

  function computeMatches(view) {
    if (!state.selected.size) return [];
    var out = [];
    (view.data || []).forEach(function (d) {
      var p = provOf(d.gb, view.prov);
      var lat = latOf(d.gb, PROV_CENTER[p] == null ? view.lat : PROV_CENTER[p]);
      var crops = cropList(p);
      for (var i = 0; i < crops.length; i++) {
        if (state.selected.has(crops[i] + "|" + stageOf(crops[i], lat, NOW).stage)) {
          out.push(d); return;
        }
      }
    });
    return out;
  }

  function renderFoot() {
    var foot = document.getElementById("pkFoot");
    if (!foot || !state.view) return;
    var unit = state.view.level === "country" ? "省" : (state.view.level === "province" ? "市" : "县");
    if (!state.selected.size) {
      foot.innerHTML = '点击作物卡片，地图以亮蓝色发光标出匹配区域 · 再次点击取消 · <span class="pk-note">物候推算，非遥感反演</span>';
      return;
    }
    var matches = computeMatches(state.view);
    foot.innerHTML = '已选 <b>' + state.selected.size + '</b> 个物候期 · 发光标记 <b>' + matches.length + '</b> 个' + unit +
      ' · 点击卡片可取消 · <span class="pk-note">物候推算，非遥感反演</span>';
  }

  function scheduleHighlight(delay) {
    clearTimeout(state.highlightTimer);
    clearTimeout(state.highlightRetry);
    var run = function () {
      var ok = applyHighlight();
      // 只有地图数据尚未就绪时才补一次，避免 700ms 后二次重绘造成“滞后”。
      if (!ok && state.selected.size) state.highlightRetry = setTimeout(run, 100);
    };
    if (delay === 0) run();
    else state.highlightTimer = setTimeout(run, delay == null ? 0 : delay);
  }

  function applyHighlight(force) {
    if (!state.view) return false;
    var cd = getChartData();
    if (!cd || !cd.data || !cd.data.length) return false;
    var selected = state.selected;
    var selectedKey = Array.from(selected).sort().join("~");
    var dataKey = cd.data.length + "|" + (cd.data[0] && (cd.data[0].gb || cd.data[0].name) || "") +
      "|" + (cd.data[cd.data.length - 1] && (cd.data[cd.data.length - 1].gb || cd.data[cd.data.length - 1].name) || "");
    var sig = state.viewKey + "|" + dataKey + "|" + selectedKey;
    if (!force && state.highlightApplied && sig === state.highlightSig) return true;
    if (!selected.size) {
      if (state.highlightApplied && state.baseData) {
        try {
          cd.chart.setOption({
            series: [{ data: JSON.parse(JSON.stringify(state.baseData)), animation: false, animationDuration: 0, animationDurationUpdate: 0 }]
          }, { lazyUpdate: true });
        } catch (e) {
          console.warn("物候期地图恢复失败：", e);
        }
      }
      state.highlightApplied = false;
      state.highlightSig = "";
      state.baseData = null;
      return true;
    }
    if (!state.baseData) {
      state.baseData = JSON.parse(JSON.stringify(cd.data || []));
    }
    var matches = computeMatches(state.view);
    var matchGb = {};
    var matchNoGb = [];
    matches.forEach(function (d) {
      if (d.gb) matchGb[d.gb] = 1;
      else matchNoGb.push(d);
    });
    var data = state.baseData.map(function (d) {
      var on = d.gb ? !!matchGb[d.gb] : matchNoGb.indexOf(d) >= 0;
      if (!on) return d;
      var item = JSON.parse(JSON.stringify(d));
      item.itemStyle = item.itemStyle || {};
      // 保留原长势底色，叠加更明显的蓝色调柔光填充，再用亮蓝描边和发光强化联动。
      item.itemStyle.areaColor = blueTint(item.itemStyle.areaColor || "#eef2ec", 0.76);
      item.itemStyle.borderColor = "rgba(47,185,245,0.98)";
      item.itemStyle.borderWidth = 2.2;
      // 大面积阴影在低配电脑上重绘很慢；用高对比描边替代发光，保住联动辨识度。
      item.itemStyle.shadowBlur = 0;
      item.itemStyle.shadowColor = "transparent";
      item.itemStyle.shadowOffsetX = 0;
      item.itemStyle.shadowOffsetY = 0;
      return item;
    });
    try {
      cd.chart.setOption({
        animation: false,
        animationDuration: 0,
        animationDurationUpdate: 0,
        series: [{ data: data, animation: false, animationDuration: 0, animationDurationUpdate: 0 }]
      }, { lazyUpdate: true });
      state.highlightApplied = true;
      state.highlightSig = sig;
    } catch (e) {
      console.warn("物候期地图高亮失败：", e);
      return false;
    }
    return true;
  }

  function refresh() {
    var view = getView();
    if (!view) return;
    ensurePanel(view);
    var key = view.level + "|" + view.name + "|" + (view.gb || "");
    if (key !== state.viewKey) {
      if (state.highlightRaf) { cancelAnimationFrame(state.highlightRaf); state.highlightRaf = 0; }
      state.viewKey = key;
      state.selected.clear();
      state.baseData = null;
      state.highlightApplied = false;
      state.highlightSig = "";
      state.chipsSig = "";
    }
    state.view = view;
    renderPanel();
    renderChips();
    renderFoot();
    scheduleHighlight(0);
  }

  function scheduleRefresh(delay) {
    clearTimeout(state.timer);
    state.timer = setTimeout(refresh, delay == null ? 140 : delay);
  }

  function bind() {
    window.addEventListener("regionselect", function () {
      // 先立即刷新一次，再用短延迟补齐异步边界数据；不再固定等 180ms。
      refresh();
      setTimeout(refresh, 160);
      setTimeout(refresh, 600);
      setTimeout(refresh, 1200);
    });
    window.addEventListener("mapready", function () { scheduleRefresh(120); });
    window.addEventListener("dataupdate", function () { scheduleRefresh(120); });
    var crumbs = document.getElementById("crumbs");
    if (crumbs && window.MutationObserver) {
      new MutationObserver(function () { scheduleRefresh(0); }).observe(crumbs, { childList: true, subtree: true, characterData: true });
    }
    var report = document.getElementById("reportScroll");
    if (report && window.MutationObserver) {
      new MutationObserver(function (records) {
        var onlyPanel = state.panel && records.every(function (r) {
          return r.target === state.panel || (state.panel.contains && state.panel.contains(r.target));
        });
        if (!onlyPanel) scheduleRefresh(100);
      }).observe(report, { childList: true, subtree: true, characterData: true });
    }
  }

  function loadCentroids() {
    if (state.centroids) return Promise.resolve(state.centroids);
    var p;
    if (window.NQData && typeof NQData.centroids === "function") {
      p = NQData.centroids();
    } else {
      p = fetch("data/centroids.json").then(function (r) {
        if (!r.ok) throw new Error("centroids HTTP " + r.status);
        return r.json();
      });
    }
    return p.then(function (c) { state.centroids = c || {}; return state.centroids; })
      .catch(function (e) { console.warn("物候期 KPI：行政区中心点加载失败", e); state.centroids = {}; return state.centroids; });
  }

  function init() {
    if (!document.getElementById("map") || !document.getElementById("crumbs") || !document.querySelector(".report-panel")) return false;
    var chart = window.echarts && echarts.getInstanceByDom(document.getElementById("map"));
    if (!chart) return false;
    if (state.centroids) { refresh(); return true; }
    loadCentroids().then(function () { bind(); refresh(); });
    return true;
  }

  var tries = 0;
  state.initTimer = setInterval(function () {
    tries++;
    if (init() || tries > 80) clearInterval(state.initTimer);
  }, 250);

  window.NQPhenology = {
    refresh: refresh,
    stageOf: stageOf,
    countryChips: countryChips,
    crops: PROV_CROPS,
    calendar: CAL,
    version: "20261210f"
  };
})();


