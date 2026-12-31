/* 物候期：全国/省/市/县主要农作物当前物候期，以 KPI 卡片展示并联动左侧地图。
   优先使用各县上报的县级农事历；无县级记录的单元回退到省级农事历 + 行政区纬度。
   休眠/非生长期卡片显示“非生长期”，只表达该作物当前无活跃物候期。 */
/* 物候作物家族别名唯一来源：右侧物候卡与“物候进度”子页共用同一份表，避免两份表漂移。 */
(function () {
  "use strict";
  if (window.NQ_PHENOLOGY_CROPS) return;
  // 注意：“晚稻”归并到“双季晚稻”，统一按“双季晚稻”展示。
  var FAMILY_MEMBERS = {
    "冬小麦": ["冬小麦", "小麦", "旱茬冬小麦", "稻茬冬小麦"],
    "春小麦": ["春小麦"],
    "玉米": ["玉米", "春玉米", "夏玉米", "秋玉米", "冬玉米", "鲜食玉米", "青贮玉米", "复播青贮玉米", "青玉米", "甜玉米", "半夏玉米", "秋冬玉米"],
    "大豆": ["大豆", "春大豆", "夏大豆", "秋大豆", "秋收大豆", "夏豆"],
    "油菜": ["油菜", "冬油菜", "春油菜", "直播油菜籽", "冬油菜籽", "移栽油菜籽"],
    "中稻和一季晚稻": ["中稻和一季晚稻", "中稻", "水稻", "粳稻", "旱稻"],
    "早稻": ["早稻"],
    "双季晚稻": ["双季晚稻", "晚稻"],
    "马铃薯": ["马铃薯", "土豆", "春马铃薯", "夏马铃薯", "秋马铃薯", "冬马铃薯", "冬种马铃薯", "春种马铃薯", "冬播马铃薯"],
    "甘薯": ["甘薯", "红薯", "山芋", "夏红薯", "春红薯", "冬红薯", "夏山芋", "夏甘薯", "秋甘薯", "薯类", "其他薯类"],
    "花生": ["花生", "春花生", "夏花生", "秋花生", "花生夏花生"],
    "甘蔗": ["甘蔗", "果蔗", "黑皮果蔗", "糖料"],
    "棉花": ["棉花"],
    "高粱": ["高粱", "高梁", "夏高粱"],
    "谷子": ["谷子", "春谷子", "夏谷子", "小米"],
    "杂豆": ["杂豆", "其它杂豆", "其他杂豆", "其他豆类", "其它豆类", "豆类", "夏杂豆", "豌豆", "蚕豆", "蚕豌豆", "蚕豆豌豆", "红小豆", "红豆", "绿豆", "鹰嘴豆", "红芸豆"],
    "大蒜": ["大蒜", "蒜头", "大蒜头"],
    "柑橘": ["柑橘", "其他柑橘", "沃柑", "砂糖橘", "橙", "柚子", "柑", "橘", "柠檬", "佛手柑"]
  };
  var CROP_FAMILY = {};
  Object.keys(FAMILY_MEMBERS).forEach(function (fam) {
    FAMILY_MEMBERS[fam].forEach(function (alias) { CROP_FAMILY[alias] = fam; });
  });
  // 仅展示主要农作物和大宗经济作物；其余作物仍保留在数据中，但不在物候面板展示。
  var MAJOR_FAMILIES = {
    "冬小麦": 1, "春小麦": 1, "玉米": 1, "大豆": 1, "油菜": 1,
    "中稻和一季晚稻": 1, "早稻": 1, "双季晚稻": 1,
    "马铃薯": 1, "甘薯": 1, "花生": 1, "棉花": 1, "甘蔗": 1
  };
  function familyOf(crop) { crop = String(crop || ""); return CROP_FAMILY[crop] || crop; }
  function familyAliases(crop) {
    var fam = familyOf(crop);
    return FAMILY_MEMBERS[fam] ? FAMILY_MEMBERS[fam].slice() : [String(crop || "")];
  }
  function isMajorFamily(fam) { return !!MAJOR_FAMILIES[fam]; }
  window.NQ_PHENOLOGY_CROPS = {
    version: 1,
    familyMembers: FAMILY_MEMBERS,
    cropFamily: CROP_FAMILY,
    majorFamilies: MAJOR_FAMILIES,
    familyOf: familyOf,
    familyAliases: familyAliases,
    isMajorFamily: isMajorFamily
  };
})();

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
    "冬小麦": [35, -1.5, [
      ["播种期", 10, 1, 10, 20], ["出苗期", 10, 21, 11, 10], ["分蘖期", 11, 11, 12, 10],
      ["越冬期", 12, 11, 2, 20], ["返青期", 2, 21, 3, 15], ["拔节期", 3, 16, 4, 10],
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
      ["灌浆期", 9, 11, 10, 10], ["成熟期", 10, 11, 11, 10], ["非生长期", 11, 11, 4, 9]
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
      ["开花期", 6, 21, 7, 31], ["结铃期", 8, 1, 8, 31], ["吐絮期", 9, 1, 9, 20],
      ["采收期", 9, 21, 10, 15], ["非生长期", 10, 16, 4, 9]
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

  // 作物别名家族由文件顶部唯一来源 window.NQ_PHENOLOGY_CROPS 提供，避免两份表漂移。
  var CROP_META = window.NQ_PHENOLOGY_CROPS;
  var familyOf = CROP_META.familyOf;
  var familyAliases = CROP_META.familyAliases;
  var isMajorFamily = CROP_META.isMajorFamily;
  var MAIN_FAMILIES = { "冬小麦": 1, "玉米": 1, "大豆": 1, "油菜": 1, "中稻和一季晚稻": 1, "春小麦": 1, "双季晚稻": 1, "甘蔗": 1, "棉花": 1 };

  // 仅用于缺失物候记录时的参考农事历提示，不改变右侧物候源匹配规则。
  CAL["玉米"] = CAL["夏玉米"];
  CAL["双季晚稻"] = CAL["晚稻"];

  var MONTH_DAYS = [0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  var LEAP = false; // 2026 非闰年；物候窗口按常年 365 天处理
  var NOW = new Date();
  var state = {
    selected: new Set(),
    centroids: null,
    local: null,
    localPromise: null,
    panelObs: null,
    localSig: "",
    viewKey: "",
    view: null,
    chips: [],
    allChips: [],
    chipsSig: "",
    stageMode: "growing",
    expanded: false,
    countryCacheKey: "",
    countryCache: null,
    baseData: null,
    highlightApplied: false,
    highlightSig: "",
    painted: null,
    hoverTimer: null,
    guardTimer: null,
    panel: null,
    layers: {},
    layerHost: null,
    layerW: 0,
    layerH: 0,
    prebuildTimer: null,
    prebuildTries: 0,
    roamTimer: null,
    roamDirty: false,
    dayTimer: null,
    asOfKey: "",
    layerDataSig: "",
    timer: null,
    highlightTimer: null,
    highlightRetry: null,
    highlightRaf: 0,
    initTimer: null,
    calendarKey: "",
    calendarCache: {}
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
  function dateLabel(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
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

  function calKeyOf(crop) {
    if (crop === "中稻和一季晚稻") return "水稻";
    if (CAL[crop]) return crop;
    var fam = familyOf(crop);
    if (CAL[fam]) return fam;
    if (fam === "中稻和一季晚稻") return "水稻";
    var aliases = familyAliases(crop);
    for (var i = 0; i < aliases.length; i++) {
      if (CAL[aliases[i]]) return aliases[i];
    }
    return crop;
  }

  function isLateStage(stage, crop, lat) {
    // 农事历已过生长期时，仅允许低纬晚熟区的晚稻/玉米/大豆后期成熟类物候作为例外；
    // 剔除冬季仍记“幼苗期/三叶期/分蘖期”等明显错位数据，以及北方错位的成熟/采收记录。
    var s = String(stage || "");
    var lateCrops = { "晚稻": 1, "双季晚稻": 1, "春玉米": 1, "夏玉米": 1, "玉米": 1, "大豆": 1 };
    if (!lateCrops[crop]) return false;
    if (lat == null || Number(lat) > 26.5) return false;
    var keys = ["灌浆", "乳熟", "蜡熟", "完熟", "成熟", "采收", "收获", "采烤", "角果发育成熟"];
    for (var i = 0; i < keys.length; i++) if (s.indexOf(keys[i]) >= 0) return true;
    return false;
  }

  function stageOf(crop, lat, date) {
    var c = CAL[calKeyOf(crop)];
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

  var INACTIVE_RE = /非生长期|休耕|休棚|休闲|闲置|休眠|枯萎|落叶|上茬收割|上茬收获|清理农田|下茬作物播前准备|播前准备|育苗准备|晒棚|修剪施肥|整地|待栽/;

  function isActiveStage(stage) {
    return !!stage && !INACTIVE_RE.test(stage);
  }

  // 主体原则：卡片主值永远是票数最多的物候期；票数分散时只降置信度，
  // 不把少数地区的特殊物候期提升为主值。
  function rankStages(counts, total) {
    var arr = [];
    for (var s in counts) {
      if (!Object.prototype.hasOwnProperty.call(counts, s)) continue;
      arr.push({
        stage: s,
        count: counts[s],
        share: total ? counts[s] / total : 0
      });
    }
    arr.sort(function (a, b) {
      return b.count - a.count ||
        (isActiveStage(b.stage) ? 1 : 0) - (isActiveStage(a.stage) ? 1 : 0) ||
        a.stage.localeCompare(b.stage, "zh");
    });
    return arr;
  }

  function confidenceOf(share, conflict) {
    if (conflict > 2) return "低";
    if (conflict > 0) return "中";
    if (share >= 0.8) return "高";
    if (share >= 0.6) return "中";
    return "低";
  }

  function buildLocal(data) {
    var idx = {
      data: data,
      county: data.county || {},
      stages: (data.meta && data.meta.stages) || [""],
      cityCrops: {},
      cropProvinces: {},
      anyProv: {},
      anyCity: {},
      byProv: {},
      byCity: {},
      sig: (data.meta && (data.meta.generated_at || "")) + "|" + (data.meta && (data.meta.cleaned_at || "")) + "|" +
      (data.meta && data.meta.double_late_rice_supplement && (data.meta.double_late_rice_supplement.date || "")) + "|" +
      ((data.meta && data.meta.county_count) || 0)
    };
    for (var code in idx.county) {
      if (!Object.prototype.hasOwnProperty.call(idx.county, code)) continue;
      var rec = idx.county[code] || {};
      var p = code.slice(0, 2), city = code.slice(0, 4);
      idx.anyProv[p] = 1;
      idx.anyCity[city] = 1;
      if (!idx.byProv[p]) idx.byProv[p] = [];
      if (!idx.byCity[city]) idx.byCity[city] = [];
      idx.byProv[p].push(code);
      idx.byCity[city].push(code);
      for (var rawCrop in (rec.c || {})) {
        if (!Object.prototype.hasOwnProperty.call(rec.c, rawCrop)) continue;
        var crop = familyOf(rawCrop); // “晚稻”等别名归并到对应作物家族（双季晚稻）
        if (!idx.cityCrops[city]) idx.cityCrops[city] = {};
        idx.cityCrops[city][crop] = (idx.cityCrops[city][crop] || 0) + 1;
        if (!idx.cropProvinces[crop]) idx.cropProvinces[crop] = {};
        idx.cropProvinces[crop][p] = 1;
      }
    }
    return idx;
  }

  function localCode(gb) { return String(gb || "").slice(3, 9); }
  function localPrefix(gb, level) {
    gb = String(gb || "");
    if (level === "country" || level === "province") return gb.slice(3, 5);
    if (level === "city") return gb.slice(3, 7);
    return gb.slice(3, 9);
  }

  function localStageAt(rec, crop, date, lat) {
    var item = rec && rec.c && rec.c[crop];
    if (!item) return null;
    var d = date || NOW;
    var ck = dateLabel(d) + "|" + crop;
    if (rec.__pkCache && rec.__pkCache.k === ck) return rec.__pkCache.v;
    var month = d.getMonth();
    var day = d.getDate();
    var slot = month * 3 + (day <= 10 ? 0 : (day <= 20 ? 1 : 2));
    var vals = item.v || [];
    var idx = vals[slot] || 0;
    // 当前旬为空时，只在本月内找最近的有效旬；不跨月，避免把上个月的物候当成当前物候。
    if (!idx) {
      for (var k = 0; k < 3; k++) {
        var j = month * 3 + k;
        if (vals[j]) { idx = vals[j]; break; }
      }
    }
    var out;
    var hasAny = false;
    for (var z = 0; z < vals.length; z++) { if (vals[z]) { hasAny = true; break; } }
    var fb = stageOf(crop, lat == null ? 35 : lat, d);
    var hasCal = !!CAL[calKeyOf(crop)];
    var calActive = hasCal && fb.active && fb.stage && fb.stage !== "—" && fb.stage !== "非生长期";
    if (!idx) {
      // 县级源表缺月（如有冬春物候但缺冬季月份）不等于非生长期：
      // 当月无阶段且农事历为生长期时，回退到随纬度平移的参考农事历。
      if (hasCal && calActive) {
        out = { stage: fb.stage, active: true, present: true, fallback: true };
      } else if (hasAny || hasCal) {
        // 有作物记录但当前旬/当月无有效阶段，且农事历也为非生长期 → 非生长期。
        out = { stage: "非生长期", active: false, present: true };
      } else {
        // 整条作物记录 36 旬全空且无农事历 = 源表没有该作物记录。
        out = { stage: "无记录", active: false, present: false };
      }
    } else {
      var stage = state.local.stages[idx] || "非生长期";
      var locActive = isActiveStage(stage);
      if (hasCal && !calActive) {
        // 农事历已判非生长期：只保留后期成熟/收获例外，避免源表 12 月错位阶段被当成生长期。
        out = (locActive && isLateStage(stage, crop, lat))
          ? { stage: stage, active: true, present: true, late: true }
          : { stage: "非生长期", active: false, present: true };
      } else {
        out = { stage: stage, active: locActive, present: true };
      }
    }
    rec.__pkCache = { k: ck, v: out };
    return out;
  }

  function cityPrefixes(gb) {
    var s = String(gb || "");
    var prov = s.slice(3, 5);
    // 直辖市市级行政码为 xx00，但县级单元前缀为 xx01（重庆含 5001/5002），需合并同省全部市级前缀。
    if (["11", "12", "31", "50"].indexOf(prov) >= 0) {
      var keys = Object.keys(state.local.byCity).filter(function (k) { return k.slice(0, 2) === prov; });
      if (keys.length) return keys;
    }
    return [s.slice(3, 7)];
  }

  function localAggregateFor(gb, level, crop, date) {
    var out = { crop: crop, stage: "非生长期", active: false, count: 0, total: 0, present: false, local: true, share: 0, confidence: "低", ref: "" };
    if (!state.local) return out;
    var codes;
    if (level === "county") {
      var exactCode = localCode(gb);
      codes = exactCode ? [exactCode] : null;
    } else if (level === "city") {
      codes = [];
      cityPrefixes(gb).forEach(function (p) { codes = codes.concat(state.local.byCity[p] || []); });
    } else if (level === "province") {
      codes = state.local.byProv[String(gb || "").slice(3, 5)];
    } else {
      codes = state.local.byProv[localPrefix(gb, level)];
    }
    if (!codes || !codes.length) return out;
    var aliases = familyAliases(crop);
    var exact = level === "county";
    var stages = {};
    var countyConflict = 0;
    for (var i = 0; i < codes.length; i++) {
      var code = codes[i];
      var rec = state.local.county[code];
      if (!rec || !rec.c) continue;
      var chosen = null, fallback = null;
      for (var ai = 0; ai < aliases.length; ai++) {
        var alias = aliases[ai];
        if (!Object.prototype.hasOwnProperty.call(rec.c, alias)) continue;
        var cand = localStageAt(rec, alias, date, latOf("156" + code));
        if (!cand) continue;
        var pick = { st: cand, alias: alias };
        if (cand.present && cand.active) { chosen = pick; break; }
        if (cand.present && !fallback) fallback = pick;
        else if (!fallback) fallback = pick;
      }
      chosen = chosen || fallback;
      if (!chosen) continue;
      var st = chosen.st;
      var usedAlias = chosen.alias;
      if (rec.c[usedAlias] && rec.c[usedAlias].ref) out.ref = rec.c[usedAlias].ref;
      if (!st.present) { out.noRecord = (out.noRecord || 0) + 1; continue; }
      out.total++;
      stages[st.stage] = (stages[st.stage] || 0) + 1;
      if (exact) countyConflict = (rec.c[usedAlias].x || 0);
    }
    if (out.total) {
      var ranked = rankStages(stages, out.total);
      var best = ranked[0];
      out.present = true;
      out.stage = best.stage || "非生长期";
      out.active = isActiveStage(out.stage);
      out.scopeOnly = !out.active;
      out.count = best.count;
      out.share = best.share;
      out.confidence = confidenceOf(best.share, countyConflict);
      if (ranked[1]) {
        out.minorStage = ranked[1].stage;
        out.minorCount = ranked[1].count;
        out.minorShare = ranked[1].share;
      }
    }
    return out;
  }

  function localUnitHasData(gb, level) {
    if (!state.local) return false;
    if (level === "country" || level === "province") return !!state.local.anyProv[String(gb || "").slice(3, 5)];
    if (level === "city") return !!state.local.anyCity[String(gb || "").slice(3, 7)];
    return !!state.local.county[localCode(gb)];
  }

  function topCropKeys(counts, limit) {
    var arr = Object.keys(counts || {}).sort(function (a, b) {
      return (counts[b] || 0) - (counts[a] || 0) || a.localeCompare(b, "zh");
    });
    return limit > 0 ? arr.slice(0, limit) : arr;
  }

  function cityCropCounts(gb) {
    var merged = {};
    cityPrefixes(gb).forEach(function (p) {
      var cc = state.local.cityCrops[p] || {};
      Object.keys(cc).forEach(function (crop) { merged[crop] = (merged[crop] || 0) + cc[crop]; });
    });
    return merged;
  }

  function localCropNames(view) {
    if (!state.local || !view) return null;
    function keepMajor(list) {
      return (list || []).filter(function (c) { return isMajorFamily(familyOf(c)); });
    }
    if (view.level === "province") {
      var pv = state.local.data.province && state.local.data.province[view.prov];
      return pv && pv.c ? keepMajor(topCropKeys(pv.c, 0)) : null;
    }
    if (view.level === "city") {
      var cityCounts = cityCropCounts(view.gb);
      return Object.keys(cityCounts).length ? keepMajor(topCropKeys(cityCounts, 0)) : null;
    }
    if (view.level === "county") {
      var rec = state.local.county[localCode(view.gb)];
      if (!rec || !rec.c) return null;
      var keys = keepMajor(Object.keys(rec.c));
      keys.sort(function (a, b) {
        var A = rec.c[a], B = rec.c[b];
        return (B.a || 0) - (A.a || 0) || (B.n || 0) - (A.n || 0) || a.localeCompare(b, "zh");
      });
      return keys;
    }
    return null;
  }

  function countLocalMatches(view, crop, stage, scope) {
    var n = 0;
    (view.data || []).forEach(function (d) {
      var level = view.level === "country" ? "country" : (view.level === "province" ? "city" : "county");
      var agg = localAggregateFor(d.gb, level, crop);
      if (!agg.present) return;
      if (scope || agg.stage === stage) n++;
    });
    return n;
  }

  function countLocalUnits(view, crop) {
    var n = 0;
    (view.data || []).forEach(function (d) {
      var level = view.level === "country" ? "country" : (view.level === "province" ? "city" : "county");
      var agg = localAggregateFor(d.gb, level, crop);
      if (agg.present) n++;
    });
    return n;
  }

  function localChips(view) {
    var crops = localCropNames(view);
    if (!crops || !crops.length) return null;
    var gb = view.gb;
    if (!gb && view.level === "province" && view.prov) gb = "156" + view.prov + "0000";
    if (!gb) return null;
    var arr = crops.map(function (crop) {
      var agg = localAggregateFor(gb, view.level === "province" ? "province" : view.level, crop);
      // match 只统计“与主值相同”的单元；scopeCount 才用于“分布区域”高亮。
      agg.match = countLocalMatches(view, crop, agg.stage, false);
      agg.scopeCount = countLocalMatches(view, crop, agg.stage, !agg.active);
      agg.matchTotal = countLocalUnits(view, crop);
      // 省级按“市”、市级按“县”统计，标题里的区域总数也应按当前图层单元，而不是下属县总数。
      agg.total = agg.matchTotal || agg.total;
      if (view.level !== "county") {
        agg.share = agg.matchTotal ? agg.match / agg.matchTotal : 0;
        agg.confidence = confidenceOf(agg.share, 0);
        // 少数派物候：按当前图层单元重新统计，不用县级总票数冒充。
        agg.minorStage = ""; agg.minorCount = 0; agg.minorShare = 0;
        var minor = {};
        (view.data || []).forEach(function (d) {
          var level = view.level === "province" ? "city" : "county";
          var a = localAggregateFor(d.gb, level, crop);
          if (!a.present || a.stage === agg.stage) return;
          minor[a.stage] = (minor[a.stage] || 0) + 1;
        });
        var mr = rankStages(minor, agg.matchTotal);
        if (mr[0]) {
          agg.minorStage = mr[0].stage;
          agg.minorCount = mr[0].count;
          agg.minorShare = mr[0].share;
        }
      }
      return agg;
    });
    arr.sort(function (a, b) {
      if (a.active !== b.active) return a.active ? -1 : 1;
      return (b.match || 0) - (a.match || 0) || (b.total || 0) - (a.total || 0);
    });
    return arr;
  }

  // 冬小麦按主产省产量占比加权，避免“一个南方省=一个主产省”。
  var WHEAT_PROV_W = { "41": 28.1, "37": 19.0, "13": 12.0, "34": 9.7, "32": 8.6,
    "51": 4.5, "61": 3.1, "42": 2.7, "14": 2.4, "65": 2.0, "62": 1.5, "23": 1.0,
    "22": 0.8, "21": 0.6, "12": 0.5, "11": 0.4, "33": 0.4, "43": 0.4, "36": 0.3,
    "53": 0.3, "52": 0.2, "54": 0.2, "64": 0.2, "71": 0.1 };

  function localActiveSummary(crop) {
    var res = { count: 0, stages: {}, stage: "" };
    if (!state.local || !state.local.county) return res;
    var aliases = familyAliases(crop);
    var county = state.local.county || {};
    Object.keys(county).forEach(function (code) {
      var rec = county[code];
      if (!rec || !rec.c) return;
      for (var ai = 0; ai < aliases.length; ai++) {
        var alias = aliases[ai];
        if (!Object.prototype.hasOwnProperty.call(rec.c, alias)) continue;
        var cand = localStageAt(rec, alias, NOW, latOf("156" + code));
        if (cand && cand.present && cand.active) {
          res.stages[cand.stage] = (res.stages[cand.stage] || 0) + 1;
          res.count++;
          break;
        }
      }
    });
    var ranked = rankStages(res.stages, res.count);
    if (ranked[0]) res.stage = ranked[0].stage;
    return res;
  }

  function localCountryChips() {
    if (!state.local) return null;
    var cacheKey = dateLabel(NOW) + "|" + state.local.sig;
    if (state.countryCacheKey === cacheKey && state.countryCache) return state.countryCache.slice();
    var crops = Object.keys(state.local.cropProvinces).filter(function (c) { return isMajorFamily(familyOf(c)); }).sort(function (a, b) {
      return Object.keys(state.local.cropProvinces[b]).length - Object.keys(state.local.cropProvinces[a]).length ||
        a.localeCompare(b, "zh");
    });
    var arr = [];
    crops.forEach(function (crop) {
      var provs = state.local.cropProvinces[crop] || {};
      var stages = {}, rawStages = {}, total = 0, weightTotal = 0;
      for (var p in provs) {
        var agg = localAggregateFor("156" + p + "0000", "country", crop);
        if (!agg.present) continue;
        var weight = crop === "冬小麦" ? (WHEAT_PROV_W[p] || 0.2) : 1;
        total++;
        weightTotal += weight;
        stages[agg.stage] = (stages[agg.stage] || 0) + weight;
        rawStages[agg.stage] = (rawStages[agg.stage] || 0) + 1;
      }
      if (!total) return;
      var ranked = rankStages(stages, weightTotal);
      var best = ranked[0];
      var activeSummary = localActiveSummary(crop);
      arr.push({
        crop: crop, stage: best.stage || "非生长期", active: isActiveStage(best.stage),
        localActiveStage: activeSummary.stage || "", localActiveCount: activeSummary.count || 0,
        count: total, match: rawStages[best.stage] || 0, total: total, local: true,
        share: best.share, confidence: confidenceOf(best.share, 0),
        minorStage: ranked[1] ? ranked[1].stage : "",
        minorCount: ranked[1] ? (rawStages[ranked[1].stage] || 0) : 0,
        minorShare: ranked[1] ? ranked[1].share : 0,
        weighted: crop === "冬小麦",
        scopeOnly: !isActiveStage(best.stage)
      });
    });
    arr.sort(function (a, b) {
      if (a.active !== b.active) return a.active ? -1 : 1;
      return b.count - a.count || (b.match || 0) - (a.match || 0);
    });
    state.countryCacheKey = cacheKey;
    state.countryCache = arr;
    return arr.slice();
  }

  function countryChips() {
    var local = localCountryChips();
    if (local && local.length) return local;
    var stats = {};
    Object.keys(PROV_NAMES).forEach(function (p) {
      var lat = PROV_CENTER[p] == null ? 35 : PROV_CENTER[p];
      cropList(p).forEach(function (crop) {
        if (crop === "花卉" || !isMajorFamily(familyOf(crop))) return;
        var st = stageOf(crop, lat, NOW);
        if (!st.stage || st.stage === "—") return;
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
      if (bestStage) {
        var act = isActiveStage(bestStage);
        arr.push({ crop: crop, stage: bestStage, count: bestN, total: stats[crop].total, active: act, scopeOnly: !act });
      }
    });
    arr.sort(function (a, b) {
      if (a.active !== b.active) return a.active ? -1 : 1;
      return b.count - a.count || b.total - a.total;
    });
    return arr;
  }

  function calendarChips(view) {
    var seen = {}, arr = [];
    cropList(view.prov).forEach(function (rawCrop) {
      var crop = familyOf(rawCrop);
      if (!isMajorFamily(crop) || seen[crop]) return;
      seen[crop] = 1;
      var st = stageOf(crop, view.lat, NOW);
      arr.push({ crop: crop, stage: st.stage, progress: st.progress, active: st.active, scopeOnly: !st.active });
    });
    arr.sort(function (a, b) {
      if (a.active !== b.active) return a.active ? -1 : 1;
      return b.progress - a.progress;
    });
    return arr;
  }

  function leftActiveCropNames() {
    var out = [], seen = {};
    var ctx = window.NQMapBridge && typeof window.NQMapBridge.getContext === "function" ? window.NQMapBridge.getContext() : null;
    if (ctx && ctx.activeCrops && ctx.adminIndex && ctx.adminIndex.crops) {
      ctx.activeCrops.forEach(function (k) {
        var c = ctx.adminIndex.crops[k];
        var nm = c && c.name;
        if (nm && !seen[nm]) { seen[nm] = 1; out.push(nm); }
      });
    }
    if (!out.length) {
      var sel = document.getElementById("mainCrop");
      var opt = sel && sel.options && sel.selectedIndex >= 0 ? sel.options[sel.selectedIndex] : null;
      if (opt && sel && sel.value) {
        var t = String(opt.textContent || "").replace(/（样本不足）$/, "").trim();
        if (t && t !== "暂无生长期作物") out.push(t);
      }
    }
    return out;
  }

  function mergeSourceChips(chips) {
    var groups = {}, order = [];
    (chips || []).forEach(function (c) {
      if (!c || !c.crop) return;
      var fam = familyOf(c.crop);
      if (!isMajorFamily(fam)) return;
      if (!groups[fam]) { groups[fam] = { family: fam, members: [], aliases: [] }; order.push(groups[fam]); }
      groups[fam].members.push(c);
      if (groups[fam].aliases.indexOf(c.crop) < 0) groups[fam].aliases.push(c.crop);
    });
    return order.map(function (g) {
      var members = g.members.slice();
      members.sort(function (a, b) {
        if (!!a.active !== !!b.active) return a.active ? -1 : 1;
        return (b.match || b.count || 0) - (a.match || a.count || 0) ||
          (b.total || 0) - (a.total || 0) ||
          (b.share || 0) - (a.share || 0) ||
          (b.progress || 0) - (a.progress || 0) ||
          String(a.crop).localeCompare(String(b.crop), "zh");
      });
      var rep = members[0];
      var out = {};
      for (var k in rep) if (Object.prototype.hasOwnProperty.call(rep, k)) out[k] = rep[k];
      out.family = g.family;
      out.sourceCrop = rep.crop;
      out.crop = (members.length > 1 || MAIN_FAMILIES[g.family]) ? g.family : rep.crop;
      out.aliases = g.aliases;
      out.mergedCount = members.length;
      // 本地聚合已按家族合并，别名重复时不重复累加；仅参考农事历回退的统计可合并。
      var sameStage = members.every(function (m) { return prettyStage(m.stage) === prettyStage(rep.stage); });
      if (sameStage && members.length > 1 && !rep.local) {
        var totMatch = 0, totTotal = 0, haveMatch = false;
        members.forEach(function (m) {
          if (m.match != null) { haveMatch = true; totMatch += m.match; }
          if (m.total != null) totTotal += m.total;
        });
        if (haveMatch) out.match = totMatch;
        if (totTotal) out.total = totTotal;
        if (out.total && out.match != null) {
          out.share = out.match / out.total;
          out.confidence = confidenceOf(out.share, 0);
        }
      }
      return out;
    });
  }

  function buildStageChips(view, raw) {
    var merged = mergeSourceChips(raw);
    var left = leftActiveCropNames();
    var byFamily = {};
    merged.forEach(function (c) { byFamily[c.family] = c; });
    var out = [];
    var used = {};
    var growing = state.stageMode === "growing";
    var dormantHidden = [];
    left.forEach(function (name, idx) {
      var fam = familyOf(name);
      var m = byFamily[fam];
      if (m && !used[fam]) {
        m.leftActive = true;
        m.leftOrder = idx;
        m.leftCrop = name;
        m.crop = name;
        used[fam] = true;
        if (growing) {
          if (m.active) out.push(m);
          else if (m.localActiveCount > 0 && m.localActiveStage) {
            // 全国多数区域已非生长期，但仍有部分县处于生长期（如低纬晚稻/大豆成熟期）：
            // 保留卡片并标注“局地”，避免左侧有长势、右侧无物候的错觉。
            var lm = {};
            for (var lk in m) lm[lk] = m[lk];
            lm.stage = m.localActiveStage;
            lm.active = true;
            lm.scopeOnly = false;
            lm.localActive = true;
            lm.localActiveCount = m.localActiveCount;
            lm.localActiveBaseStage = m.stage || "非生长期";
            lm.count = m.localActiveCount;
            lm.match = m.localActiveCount;
            lm.total = m.localActiveCount;
            lm.share = 1;
            lm.confidence = "";
            lm.minorStage = "";
            lm.minorCount = 0;
            lm.minorShare = 0;
            out.push(lm);
          } else dormantHidden.push(name);
        } else if (!m.active) {
          out.push(m);
        }
      } else if (!m && !used[fam]) {
        var ref = stageOf(name, view && view.lat != null ? view.lat : 35, NOW);
        used[fam] = true;
        // 本县无该作物实测物候时，优先用同省有记录县的当前旬众数作为“省级参考”，
        // 仍无同省记录才回退到参考农事历；两者都在界面明确标注“非本县实测”。
        var provCode = view && view.prov ? String(view.prov) : "";
        var provAgg = provCode && state.local ? localAggregateFor("156" + provCode + "0000", "province", name, NOW) : null;
        if (provAgg && provAgg.present) {
          out.push({
            crop: name, stage: provAgg.stage, active: !!provAgg.active, present: true, missing: false,
            inferred: true, provinceRef: true, leftActive: true, leftOrder: idx, family: fam, aliases: [],
            local: true, scopeOnly: !provAgg.active, count: provAgg.count || 0, match: provAgg.match || 0,
            total: provAgg.total || 0, share: provAgg.share || 0, confidence: "低"
          });
        } else {
          var refActive = !!ref.active && ref.stage && ref.stage !== "—";
          if (growing) {
            out.push({
              crop: name, stage: refActive ? ref.stage : "非生长期", active: refActive, present: false,
              missing: false, referenceOnly: true, inferred: true,
              leftActive: true, leftOrder: idx, family: fam, aliases: [],
              referenceStage: ref.stage || "—", referenceActive: refActive,
              local: false, scopeOnly: !refActive, progress: ref.progress || 0,
              count: 0, match: 0, total: 0, share: 0, confidence: ""
            });
          }
        }
      }
    });
    merged.forEach(function (c) {
      if (c.leftActive) return;
      if (growing) {
        if (c.active) out.push(c);
      } else if (!c.active) {
        out.push(c);
      }
    });
    out.sort(function (a, b) {
      if (growing) {
        if (!!a.leftActive !== !!b.leftActive) return a.leftActive ? -1 : 1;
        if (a.leftActive && b.leftActive) return (a.leftOrder || 0) - (b.leftOrder || 0);
        if (!!a.active !== !!b.active) return a.active ? -1 : 1;
      }
      return (b.match || b.count || 0) - (a.match || a.count || 0) ||
        (b.total || 0) - (a.total || 0) ||
        String(a.crop).localeCompare(String(b.crop), "zh");
    });
    out.dormantHidden = dormantHidden;
    return out;
  }

  function keyOf(c) { return c.crop + "|" + (c.scopeOnly ? "__dist__" : c.stage); }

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
        '<div class="pk-sub">主要农作物 · 县级农事历（非遥感反演） · <span id="pkAsOf"></span></div>' +
        '<label class="pk-tools" title="切换显示生长期或非生长期的作物物候">' +
          '<span class="pk-tools-label">阶段</span>' +
          '<select id="pkStageMode" class="pk-select" aria-label="物候阶段">' +
            '<option value="growing">生长期</option>' +
            '<option value="dormant">非生长期</option>' +
          '</select>' +
        '</label>' +
      '</div>' +
      '<div class="kpis kpi-strip pk-kpis" id="pkCrops"></div>' +
      '<div class="pk-more-wrap" id="pkMoreWrap" hidden><button type="button" class="pk-more-btn" id="pkMoreBtn"></button></div>' +
      '<div class="pk-gap" id="pkGap" hidden></div>' +
      '<div class="pk-foot" id="pkFoot"></div>' +
      '<div id="pkCalendar" class="pk-calendar" hidden></div>';
    state.panel = el;
    var toggleCard = function (card) {
      if (!card || card.getAttribute("data-noclick") === "1") return;
      var key = card.getAttribute("data-key");
      if (!key) return;
      var wasSelected = state.selected.has(key);
      if (wasSelected) state.selected.delete(key);
      else state.selected.add(key);
      if (!wasSelected) state.calendarKey = key;
      else if (state.calendarKey === key) state.calendarKey = "";
      // 只切换当前卡片的选中态，避免整组 KPI 重建造成点击迟滞。
      card.classList.toggle("active", !wasSelected);
      card.setAttribute("aria-pressed", !wasSelected ? "true" : "false");
      renderFoot();
      renderCalendar();
      if (state.roamDirty) {
        clearTimeout(state.roamTimer);
        state.roamDirty = false;
        clearLayers();
      }
      var painted = false;
      if (state.view) {
        try { painted = paintHighlight(); } catch (e) {}
      }
      if (painted) {
        state.highlightApplied = state.selected.size > 0;
        state.highlightSig = "";
      } else {
        // 地图数据尚未就绪时才走一次下一帧补绘。
        cancelAnimationFrame(state.highlightRaf);
        state.highlightRaf = requestAnimationFrame(function () {
          state.highlightRaf = 0;
          applyHighlight(true);
        });
      }
    };
    // 按下即反馈，比等待 click（松开鼠标后）更跟手；click 仍保留给键盘操作。
    el.addEventListener("pointerdown", function (ev) {
      if (ev.button != null && ev.button !== 0) return;
      var card = ev.target.closest ? ev.target.closest(".pk-kpi") : null;
      if (!card) return;
      card.__pkPointerAt = Date.now();
      toggleCard(card);
    }, { passive: true });
    el.addEventListener("click", function (ev) {
      var card = ev.target.closest ? ev.target.closest(".pk-kpi") : null;
      if (!card) return;
      // 同一次鼠标/触摸按下已经处理过，避免 pointerdown + click 连续切换两次。
      if (card.__pkPointerAt && Date.now() - card.__pkPointerAt < 800) {
        card.__pkPointerAt = 0;
        return;
      }
      toggleCard(card);
    });
    var stageSel = el.querySelector("#pkStageMode");
    if (stageSel) {
      stageSel.value = state.stageMode;
      stageSel.addEventListener("change", function () { setStageMode(stageSel.value); });
    }
    var moreBtn = el.querySelector("#pkMoreBtn");
    if (moreBtn) {
      moreBtn.addEventListener("click", function () {
        state.expanded = !state.expanded;
        state.chipsSig = "";
        clearLayers();
        if (!state.view) return;
        renderChips();
        scheduleHighlight(0);
        clearTimeout(state.prebuildTimer);
        state.prebuildTimer = setTimeout(prebuildLayers, 80);
      });
    }
    placePanel(view);
    watchPanel();
    return el;
  }

  function levelLabel(level) {
    return level === "country" ? "全国" : (level === "province" ? "省级" : (level === "city" ? "市级" : "县级"));
  }

  function setStageMode(mode) {
    if (mode !== "growing" && mode !== "dormant") mode = "growing";
    if (state.stageMode === mode) return;
    state.stageMode = mode;
    state.expanded = false;
    state.selected.clear();
    state.calendarKey = "";
    state.chipsSig = "";
    state.highlightSig = "";
    state.highlightApplied = false;
    clearLayers();
    var sel = document.getElementById("pkStageMode");
    if (sel && sel.value !== mode) sel.value = mode;
    refresh();
  }

  function renderPanel() {
    if (!state.panel || !state.view) return;
    var region = document.getElementById("pkRegion");
    if (region) region.textContent = state.view.name;
    var asof = document.getElementById("pkAsOf");
    if (asof) asof.textContent = "按 " + dateLabel(NOW) + " 推算";
    var stageSel = document.getElementById("pkStageMode");
    if (stageSel && stageSel.value !== state.stageMode) stageSel.value = state.stageMode;
    if (state.panel && state.local && state.local.data && state.local.data.conflicts) {
      state.panel.title = "县级农事历覆盖 " + (state.local.data.meta.county_count || "") + " 个县；样本内部冲突 " +
        state.local.data.conflicts.internal_cell_count + " 个旬/作物组合。";
    }
  }

  function renderChips() {
    if (!state.panel || !state.view) return;
    var box = document.getElementById("pkCrops");
    if (!box) return;
    var raw = state.view.level === "country" ? countryChips() : (localChips(state.view) || calendarChips(state.view));
    if ((!raw || !raw.length) && state.view.level !== "country") raw = calendarChips(state.view);
    var all = buildStageChips(state.view, raw || []);
    state.allChips = all;
    var MAX_BEFORE_EXPAND = 24;
    var visible = state.expanded ? all : all.slice(0, MAX_BEFORE_EXPAND);
    state.chips = visible;
    var moreWrap = document.getElementById("pkMoreWrap");
    var moreBtn = document.getElementById("pkMoreBtn");
    if (moreWrap && moreBtn) {
      if (all.length > MAX_BEFORE_EXPAND) {
        moreWrap.hidden = false;
        moreBtn.textContent = state.expanded ? "收起（显示前 " + MAX_BEFORE_EXPAND + " 项）" : "展开全部（共 " + all.length + " 项）";
      } else {
        moreWrap.hidden = true;
        moreBtn.textContent = "";
      }
    }
    var chips = visible;
    var sig = state.stageMode + "|" + (state.expanded ? 1 : 0) + "|" + state.view.level + "|" + chips.map(function (c) {
      return keyOf(c) + ":" + (c.count || 0) + ":" + (c.match || 0) + ":" + (c.progress || 0) + ":" + (c.active ? 1 : 0) + ":" + (c.scopeOnly ? 1 : 0) +
        ":" + (c.leftActive ? 1 : 0) + ":" + (c.missing ? 1 : 0) + ":" + (c.inferred ? 1 : 0) + ":" + (c.provinceRef ? 1 : 0) + ":" + (c.referenceOnly ? 1 : 0) + ":" + (c.aliases ? c.aliases.join(",") : "") +
        ":" + Math.round((c.share || 0) * 1000) + ":" + (c.confidence || "") + ":" + (c.minorStage || "") + ":" + (c.minorCount || 0) +
        ":" + (c.referenceStage || "") + ":" + (c.localActive ? 1 : 0) + ":" + (c.localActiveCount || 0);
    }).join("~");
    if (sig === state.chipsSig && box.children.length) {
      // 数据没变时只同步选中态，不重建整组按钮，避免点击后焦点和布局抖动。
      Array.prototype.forEach.call(box.querySelectorAll(".pk-kpi"), function (btn) {
        var on = btn.getAttribute("data-noclick") !== "1" && state.selected.has(btn.getAttribute("data-key"));
        btn.classList.toggle("active", on);
        btn.setAttribute("aria-pressed", on ? "true" : "false");
      });
      return;
    }
    state.chipsSig = sig;
    if (!chips.length) {
      var emptyMsg = state.local
        ? (state.stageMode === "dormant" ? "当前区域暂无处于非生长期的作物物候数据" : "当前区域暂无处于生长期的作物物候数据")
        : "县级农事历加载中…";
      box.innerHTML = '<span class="pk-empty">' + emptyMsg + '</span>';
      return;
    }
    box.innerHTML = chips.map(function (c) {
      var key = keyOf(c);
      var sel = !c.missing && state.selected.has(key);
      var refOnly = !!c.referenceOnly;
      var provRef = !!c.provinceRef;
      var shownStage = c.missing ? "暂无物候记录" : (c.scopeOnly ? "非生长期" : prettyStage(c.stage));
      var conf = c.confidence || "";
      var meta;
      if (refOnly) {
        meta = "参考农事历（非本地实测）";
      } else if (c.localActive) {
        meta = "局地 " + (c.localActiveCount || 0) + " 县 · 仍有生长期物候";
      } else if (provRef) {
        meta = "省级参考 · 同省 " + (c.count || 0) + " 县";
      } else if (c.missing) {
        var refTxt = (c.referenceStage && c.referenceStage !== "—") ? ("参考农事历：" + prettyStage(c.referenceStage)) : "物候源暂未收录";
        meta = refTxt;
      } else if (c.local) {
        var matched = (c.match || c.count || 0);
        var total = c.total || matched;
        var unit = state.view.level === "country" ? "省" : (state.view.level === "province" ? "市" : "县");
        if (c.leftActive && !c.active && state.stageMode === "growing") meta = "左侧长势有记录 · 物候非生长期";
        else {
          if (state.view.level === "county") meta = "本县";
          else meta = matched + (total > matched ? "/" + total : "") + unit;
          if (conf && conf !== "高") meta += " · " + conf;
          if (c.ref) meta += " · 参考";
        }
      } else {
        meta = state.view.level === "country" ? (c.count + " 省") : (c.active ? (c.progress + "%") : "");
      }
      var shareText = c.share != null ? ("；主体 " + Math.round(c.share * 100) + "%" + (conf ? " · " + conf + "置信" : "")) : "";
      var minorText = c.minorStage ? ("；少数：" + prettyStage(c.minorStage) + " " + c.minorCount + " 个区域") : "";
      var aliasText = c.aliases && c.aliases.length > 1 ? ("；物候源别名：" + c.aliases.join("/")) : (c.sourceCrop && c.sourceCrop !== c.crop ? ("；物候源作物：" + c.sourceCrop) : "");
      var title;
      if (refOnly) {
        title = c.crop + " · 参考农事历（非本地物候实测）：" + (prettyStage(c.stage) || "—") +
          "；本县及同省均无该作物县级物候记录，左侧当前有长势记录，仅作季节背景参考" + aliasText;
      } else if (c.localActive) {
        title = c.crop + " · 局地仍有生长期物候：" + (prettyStage(c.stage) || "—") +
          "（" + (c.localActiveCount || 0) + " 个县有生长期物候记录；全国多数区域当前为" + (c.localActiveBaseStage || "非生长期") + "）" + aliasText;
      } else if (provRef) {
        title = c.crop + " · 省级参考（同省 " + (c.count || 0) + " 个县有该作物物候记录，按当前旬众数推算；非本县实测）：" + (prettyStage(c.stage) || "—") +
          "；左侧当前有长势记录" + aliasText + shareText;
      } else if (c.missing) {
        title = c.crop + " · 暂无物候记录（物候源暂未收录）；左侧当前有长势记录；参考农事历（非本地物候实测）：" + (prettyStage(c.referenceStage) || "—") + aliasText;
      } else if (c.leftActive && !c.active && state.stageMode === "growing" && !c.inferred) {
        title = c.crop + " · 非生长期（物候源）" + aliasText +
          "；左侧当前有长势记录，物候与长势不一致，请复核" + shareText + minorText;
      } else {
        title = c.crop + " · " + shownStage +
          (c.local ? "（县级农事历，共 " + (c.total || 0) + " 个区域有该作物）" : "") + aliasText +
          shareText + minorText +
          (c.scopeOnly ? "；当前处于非生长期，点击查看该类作物所在区域" : "") + (c.ref ? "；" + c.ref : "");
      }
      var confCls = conf === "低" ? " conf-low" : (conf === "中" ? " conf-mid" : "");
      var cls = "kpi kpi-compact pk-kpi" + (sel ? " active" : "") +
        (c.scopeOnly && !c.missing ? " pk-scope" : "") +
        (!c.active && !c.local && !c.missing ? " pk-idle" : "") +
        (c.missing ? " pk-missing" : "") +
        (c.inferred ? " pk-ref" : "") +
        (c.leftActive && !c.active && !c.missing && !c.inferred && state.stageMode === "growing" ? " pk-conflict" : "");
      return '<button type="button" class="' + cls +
        '" data-key="' + esc(key) + '"' + (c.missing ? ' data-noclick="1" aria-disabled="true"' : "") +
        ' aria-pressed="' + (sel ? "true" : "false") +
        '" title="' + esc(title) + '">' +
        '<span class="label">' + esc(c.crop) + '</span>' +
        '<span class="value">' + esc(shownStage) + '</span>' +
        '<span class="delta flat' + confCls + '">' + esc(meta) + '</span>' +
        '</button>';
    }).join("");
  }

  function computeMatches(view, selected) {
    selected = selected || state.selected;
    if (!selected.size) return [];
    var out = [];
    var unitLevel = view.level === "country" ? "country" :
      (view.level === "province" ? "city" : "county");
    (view.data || []).forEach(function (d) {
      var p = provOf(d.gb, view.prov);
      var lat = latOf(d.gb, PROV_CENTER[p] == null ? view.lat : PROV_CENTER[p]);
      var matched = false;
      selected.forEach(function (key) {
        if (matched) return;
        var cut = key.indexOf("|");
        var crop = cut >= 0 ? key.slice(0, cut) : key;
        var stage = cut >= 0 ? key.slice(cut + 1) : "";
        var scope = stage === "__dist__";
        if (state.local) {
          var agg = localAggregateFor(d.gb, unitLevel, crop);
          if (agg.present) {
            if (scope || agg.stage === stage) matched = true;
            return;
          }
          // 该单元没有县级物候记录（如台港澳/未上报县）时才回退到省级农事历。
          if (localUnitHasData(d.gb, unitLevel)) return;
        }
        var fam = familyOf(crop);
        var crops = cropList(p);
        var hasFamily = crops.some(function (c) { return familyOf(c) === fam; });
        if (!hasFamily && familyOf(crop) !== familyOf("水稻")) {
          // 参考农事历仅覆盖本省常见作物；允许同家族别名进入后续判断。
          if (!crops.some(function (c) { return familyAliases(crop).indexOf(c) >= 0; })) return;
        }
        if (scope) { matched = true; return; }
        if (stageOf(crop, lat, NOW).stage === stage) matched = true;
      });
      if (matched) out.push(d);
    });
    return out;
  }

  var SOURCE_GAPS = [
    { prefix: "3410", text: "黄山茶叶：源表未收录，已按参考茶历补录 7 个县级单元；12 月为休眠/非生长期。" }
  ];
  function renderGap(view) {
    var gap = document.getElementById("pkGap");
    if (!gap || !view) return;
    var code = String(view.gb || "").slice(3, 7);
    var found = SOURCE_GAPS.filter(function (g) { return code === g.prefix; })[0];
    gap.hidden = !found;
    gap.textContent = found ? found.text : "";
  }

  function renderFoot() {
    var foot = document.getElementById("pkFoot");
    if (!foot || !state.view) return;
    var unit = state.view.level === "country" ? "省" : (state.view.level === "province" ? "市" : "县");
    if (!state.selected.size) {
      var conflict = state.local && state.local.data && state.local.data.conflicts;
      foot.innerHTML = '点击卡片筛选地图 · 再次点击取消' +
        (conflict ? ' · 内部冲突 ' + conflict.internal_cell_count + " 项" : "");
      var dormantHidden = (state.allChips && state.allChips.dormantHidden) || [];
      if (state.stageMode === "growing" && dormantHidden.length) {
        foot.innerHTML += ' · 另有 ' + dormantHidden.length + ' 种当前为非生长期（' +
          dormantHidden.slice(0, 4).map(function (n) { return esc(n); }).join('、') +
          (dormantHidden.length > 4 ? ' 等' : '') + '），切换“非生长期”查看';
      }
      foot.title = conflict ? "物候样本内部冲突单元格：" + conflict.internal_cell_count + " 个；详见物候数据冲突清单.csv" : "";
      return;
    }
    var matches = computeMatches(state.view);
    var hasScope = false;
    state.selected.forEach(function (k) { if (/\|__dist__$/.test(k)) hasScope = true; });
    var minor = "";
    var minorChips = (state.allChips && state.allChips.length) ? state.allChips : state.chips;
    if (state.selected.size === 1 && minorChips) {
      var onlyKey = Array.from(state.selected)[0];
      minorChips.some(function (c) {
        if (keyOf(c) !== onlyKey) return false;
        if (c.minorStage) minor = ' · <b>少数 ' + c.minorCount + '</b> 个' + unit + '：' + prettyStage(c.minorStage);
        return true;
      });
    }
    foot.innerHTML = '已选 <b>' + state.selected.size + '</b> 项' + (hasScope ? '（含非生长期）' : '') +
      ' · 蓝色标记 <b>' + matches.length + '</b> 个' + unit + minor + ' · 点击卡片取消';
  }

  var CAL_PALETTE = ["#0f766e", "#15803d", "#1d4ed8", "#7c3aed", "#b45309", "#be123c", "#0369a1", "#4d7c0f", "#a16207", "#0e7490"];
  function prettyStage(s) {
    return String(s == null ? "" : s)
      .replace(/^[?？\s]+/, "")
      .replace(/[?？\s]+$/, "")
      .replace(/[（(【\[].*$/, "")
      .trim();
  }
  function shortStage(s) {
    s = prettyStage(s).replace(/\s+/g, "");
    return s.slice(0, 2);
  }
  function stageColor(s) {
    if (!s) return "";
    if (!isActiveStage(s)) return "#cbd5e1";
    var n = 0;
    for (var i = 0; i < s.length; i++) n = (n * 31 + s.charCodeAt(i)) % 9973;
    return CAL_PALETTE[n % CAL_PALETTE.length];
  }

  // 当前视图内，选中作物逐旬的“区域主体物候期”；用于卡片下方形似日历的色块图。
  function localCalendarFor(view, crop) {
    if (!state.local || !view) return null;
    var cacheKey = view.level + "|" + (view.gb || view.name) + "|" + crop + "|" + familyOf(crop);
    if (state.calendarCache[cacheKey]) return state.calendarCache[cacheKey];
    var codes;
    if (view.level === "country") codes = Object.keys(state.local.county);
    else if (view.level === "province") codes = state.local.byProv[view.prov] || [];
    else if (view.level === "city") {
      codes = [];
      cityPrefixes(view.gb).forEach(function (p) { codes = codes.concat(state.local.byCity[p] || []); });
    } else codes = [localCode(view.gb)];
    var aliases = familyAliases(crop);
    var presentUnits = 0;
    var perSlot = [];
    for (var s = 0; s < 36; s++) perSlot.push({});
    for (var i = 0; i < codes.length; i++) {
      var rec = state.local.county[codes[i]];
      if (!rec || !rec.c) continue;
      var items = [];
      for (var ai = 0; ai < aliases.length; ai++) {
        var it = rec.c[aliases[ai]];
        if (it && it.v) items.push(it);
      }
      if (!items.length) continue;
      // 只要该县有该作物（或别名家族）的记录，就算有实测覆盖；少数旬缺记的由同纬度参考农事历补齐。
      presentUnits++;
      for (var k = 0; k < 36; k++) {
        var idx = 0, chosenStage = "";
        for (var ii = 0; ii < items.length; ii++) {
          var v = Number(items[ii].v[k] || 0);
          if (!v) continue;
          var st = state.local.stages[v] || "";
          if (!st) continue;
          if (!idx || (isActiveStage(st) && !isActiveStage(chosenStage))) { idx = v; chosenStage = st; }
        }
        if (!idx) continue;
        perSlot[k][chosenStage] = (perSlot[k][chosenStage] || 0) + 1;
      }
    }
    // 参考农事历：按当前视图纬度校正，补齐本地实测缺失的旬；明确标注为非本地实测，不冒充调查数据。
    var refLat = view.lat != null ? view.lat : (view.gb ? latOf(view.gb, PROV_CENTER[view.prov] != null ? PROV_CENTER[view.prov] : 35) : 35);
    var hasCal = !!CAL[calKeyOf(crop)];
    var cells = perSlot.map(function (counts, slot) {
      var best = "", n = 0;
      Object.keys(counts).forEach(function (st) {
        if (counts[st] > n || (counts[st] === n && isActiveStage(st) && !isActiveStage(best))) {
          best = st; n = counts[st];
        }
      });
      if (best) return { stage: best, count: n, ref: false };
      if (!hasCal) return { stage: "", count: 0, ref: false };
      var mm = Math.floor(slot / 3) + 1;
      var dd = [5, 15, 25][slot % 3];
      var refStage = stageOf(crop, refLat, new Date(NOW.getFullYear(), mm - 1, dd)).stage;
      if (!refStage || refStage === "—") return { stage: "", count: 0, ref: false };
      return { stage: refStage, count: 0, ref: true };
    });
    var hasAny = cells.some(function (c) { return !!c.stage; });
    if (!presentUnits && !hasAny) return null;
    var out = { cells: cells, units: presentUnits, crop: crop, hasRef: cells.some(function (c) { return c.ref; }) };
    state.calendarCache[cacheKey] = out;
    return out;
  }

  function renderCalendar() {
    var box = document.getElementById("pkCalendar");
    var scroll = document.getElementById("reportScroll");
    if (!box) return;
    if (!state.calendarKey && state.selected.size) state.calendarKey = Array.from(state.selected)[0];
    if (!state.calendarKey || !state.selected.size || !state.view) {
      box.hidden = true;
      box.innerHTML = "";
      if (scroll) scroll.classList.remove("has-calendar");
      return;
    }
    var cut = state.calendarKey.indexOf("|");
    var crop = cut >= 0 ? state.calendarKey.slice(0, cut) : state.calendarKey;
    var cal = localCalendarFor(state.view, crop);
    if (!cal) {
      box.hidden = true;
      box.innerHTML = "";
      if (scroll) scroll.classList.remove("has-calendar");
      return;
    }
    var calUnit = state.view.level === "county" ? "县" : "县级单元";
    var periods = ["上旬", "中旬", "下旬"];
    var months = "";
    for (var m = 0; m < 12; m++) months += "<span>" + (m + 1) + "月</span>";
    var cells = "";
    // 按月逐列填充：每个月占同一列，列内自上而下为上旬/中旬/下旬
    for (var mm = 0; mm < 12; mm++) {
      for (var r = 0; r < 3; r++) {
        var slot = mm * 3 + r;
        var c = cal.cells[slot] || { stage: "", count: 0 };
        var cleanStage = prettyStage(c.stage);
        var color = c.stage ? stageColor(c.stage) : "";
        var cls = !c.stage ? " empty" : ((!isActiveStage(c.stage) ? " idle" : "") + (c.ref ? " ref" : ""));
        var tip = (mm + 1) + "月" + periods[r] + "：" + (cleanStage || "无记录") +
          (c.ref ? "（参考农事历，非本地实测）" : (c.stage ? "（" + c.count + "/" + cal.units + " 个" + calUnit + "）" : ""));
        cells += '<span class="pk-cal-cell' + cls + '"' +
          (color ? ' style="background-color:' + color + '"' : "") +
          ' title="' + esc(tip) + '">' + esc(shortStage(c.stage)) + "</span>";
      }
    }
    var calMeta;
    if (cal.units > 0 && cal.hasRef) calMeta = cal.units + " 个" + calUnit + "有实测 · 缺失旬为参考农事历";
    else if (cal.units > 0) calMeta = cal.units + " 个" + calUnit + "有实测记录";
    else calMeta = "无本地实测 · 参考农事历（按纬度校正）";
    box.innerHTML =
      '<div class="pk-cal-head"><span class="pk-cal-title">物候日历 · ' + esc(crop) + '</span>' +
        '<span class="pk-cal-meta">' + esc(state.view.name) + " · " + esc(calMeta) + " · 上/中/下旬</span></div>" +
      '<div class="pk-cal-months">' + months + '</div>' +
      '<div class="pk-cal-grid">' + cells + '</div>' +
      '<div class="pk-cal-legend"><span class="pk-cal-key active"></span>生长阶段 ' +
        '<span class="pk-cal-key idle"></span>非生长期 ' +
        '<span class="pk-cal-key ref"></span>参考农事历（非实测） ' +
        '<span class="pk-cal-key empty"></span>无记录</div>';
    box.hidden = false;
    if (scroll) scroll.classList.add("has-calendar");
    if (window.requestAnimationFrame) requestAnimationFrame(function () { window.dispatchEvent(new Event("resize")); });
    setTimeout(function () { window.dispatchEvent(new Event("resize")); }, 0);
  }

  function scheduleHighlight(delay, force) {
    clearTimeout(state.highlightTimer);
    clearTimeout(state.highlightRetry);
    var run = function () {
      var ok = applyHighlight(force);
      // 只有地图数据尚未就绪时才补一次，避免 700ms 后二次重绘造成“滞后”。
      if (!ok && state.selected.size) state.highlightRetry = setTimeout(run, 100);
    };
    if (delay === 0) run();
    else state.highlightTimer = setTimeout(run, delay == null ? 0 : delay);
  }

  function baseStyleMap(cd) {
    var map = {};
    (cd.data || []).forEach(function (d) {
      if (!d || !d.name) return;
      var st = d.itemStyle || {};
      map[d.name] = {
        fill: st.areaColor || "#eef2ec",
        stroke: st.borderColor || "#ffffff",
        lw: st.borderWidth == null ? 0.6 : st.borderWidth
      };
    });
    return map;
  }

  function clearLayers() {
    if (state.layerHost) state.layerHost.innerHTML = "";
    state.layers = {};
    state.layerW = 0;
    state.layerH = 0;
  }

  function ensureLayerHost() {
    var map = document.getElementById("map");
    if (!map) return null;
    // 常态快速路径：图层容器已就绪时不再读图表尺寸、位置和样式。
    if (state.layerHost && state.layerHost.parentNode && state.layerW && state.layerH) {
      return { host: state.layerHost, w: state.layerW, h: state.layerH, chart: null };
    }
    var chart = getChartData();
    if (!chart || !chart.chart) return null;
    var w = chart.chart.getWidth();
    var h = chart.chart.getHeight();
    if (!w || !h) return null;
    if (window.getComputedStyle(map).position === "static") map.style.position = "relative";
    var old = document.getElementById("pkOverlay");
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var host = state.layerHost;
    if (!host || !host.parentNode) {
      host = document.createElement("div");
      host.id = "pkLayers";
      host.style.position = "absolute";
      host.style.left = "0";
      host.style.top = "0";
      host.style.pointerEvents = "none";
      host.style.zIndex = "50";
      host.setAttribute("aria-hidden", "true");
      map.appendChild(host);
      state.layerHost = host;
      state.layers = {};
    }
    if (w !== state.layerW || h !== state.layerH) {
      host.innerHTML = "";
      state.layers = {};
      state.layerW = w;
      state.layerH = h;
    }
    host.style.width = w + "px";
    host.style.height = h + "px";
    return { host: host, w: w, h: h, chart: chart.chart };
  }

  function drawLayer(cv, matches, o) {
    var ctx = cv.getContext("2d");
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
    if (!matches || !matches.length) return 0;
    var cd = getChartData();
    if (!cd || !cd.chart) return 0;
    var names = {};
    matches.forEach(function (d) { if (d && d.name) names[d.name] = 1; });
    var data = cd.chart.getModel().getSeriesByIndex(0).getData();
    var drawn = 0;
    for (var i = 0; i < data.count(); i++) {
      var nm = data.getName(i);
      if (!nm || !names[nm]) continue;
      var g = data.getItemGraphicEl(i);
      var p = (g && g._children && g._children[0]) || g;
      if (!p || !p.buildPath || !p.shape) continue;
      ctx.save();
      try {
        var m = p.getComputedTransform && p.getComputedTransform();
        if (m) ctx.transform(m[0], m[1], m[2], m[3], m[4], m[5]);
        ctx.beginPath();
        p.buildPath(ctx, p.shape);
        ctx.fillStyle = "rgba(47,169,255,0.76)";
        ctx.fill();
        ctx.strokeStyle = "rgba(47,185,245,0.98)";
        ctx.lineWidth = 2.2;
        ctx.stroke();
        drawn++;
      } catch (e) {}
      ctx.restore();
    }
    return drawn;
  }

  function layerFor(key) {
    var cd = getChartData();
    if (!cd || !cd.data || !cd.data.length || !state.view || !state.view.data || !state.view.data.length) return null;
    var o = ensureLayerHost();
    if (!o) return null;
    var cv = state.layers[key];
    var chip = null;
    var chipsForLayer = (state.allChips && state.allChips.length) ? state.allChips : state.chips;
    for (var i = 0; i < (chipsForLayer || []).length; i++) {
      if (keyOf(chipsForLayer[i]) === key) { chip = chipsForLayer[i]; break; }
    }
    if (!chip) return null;
    if (!cv) {
      cv = document.createElement("canvas");
      cv.className = "pk-layer";
      cv.setAttribute("data-key", key);
      cv.style.position = "absolute";
      cv.style.left = "0";
      cv.style.top = "0";
      cv.style.width = "100%";
      cv.style.height = "100%";
      cv.style.pointerEvents = "none";
      cv.style.display = "block";
      cv.style.visibility = "hidden";
      cv.width = o.w;
      cv.height = o.h;
      o.host.appendChild(cv);
      state.layers[key] = cv;
    }
    if (!cv.__drawn) {
      var one = new Set([key]);
      cv.__drawn = drawLayer(cv, computeMatches(state.view, one), o);
    }
    return cv;
  }

  // 点击时只切换预渲染图层的可见性，不再整块清空/重画 canvas。
  function paintHighlight() {
    var host = state.layerHost;
    if ((!host || !host.parentNode) && !ensureLayerHost()) return false;
    if (!state.selected.size) {
      Object.keys(state.layers).forEach(function (k) { state.layers[k].style.visibility = "hidden"; });
      return true;
    }
    Object.keys(state.layers).forEach(function (k) {
      state.layers[k].style.visibility = state.selected.has(k) ? "visible" : "hidden";
    });
    var ok = false;
    state.selected.forEach(function (key) {
      var l = layerFor(key);
      if (l) {
        l.style.visibility = "visible";
        if (l.__drawn) ok = true;
      }
    });
    return ok;
  }

  function bindChartHover() {
    var cd = getChartData();
    if (!cd || !cd.chart || !cd.chart.on) return;
    var chart = cd.chart;
    if (chart.__pkHoverBound) return;
    chart.__pkHoverBound = true;
    var repaint = function () {
      if (!state.selected.size) return;
      clearTimeout(state.hoverTimer);
      state.hoverTimer = setTimeout(function () {
        if (state.view) paintHighlight(computeMatches(state.view));
      }, 16);
    };
    chart.on("mouseout", repaint);
    chart.on("globalout", repaint);
  }

  function selectedNeedsPaint() {
    var cd = getChartData();
    if (!cd || !cd.chart || !state.selected.size) return false;
    var names = {};
    computeMatches(state.view).forEach(function (d) { if (d && d.name) names[d.name] = 1; });
    var data = cd.chart.getModel().getSeriesByIndex(0).getData();
    for (var i = 0; i < data.count(); i++) {
      var nm = data.getName(i);
      if (!nm || !names[nm]) continue;
      var g = data.getItemGraphicEl(i);
      var p = (g && g._children && g._children[0]) || g;
      if (p && p.style && String(p.style.stroke).indexOf("47,185,245") < 0) return true;
    }
    return false;
  }

  function ensurePaint() {
    if (!state.view || !state.selected.size) return;
    if (selectedNeedsPaint()) paintHighlight(computeMatches(state.view));
  }

  function bindChartGuard() {
    var cd = getChartData();
    if (!cd || !cd.chart || !cd.chart.on) return;
    var chart = cd.chart;
    if (chart.__pkGuardBound) return;
    chart.__pkGuardBound = true;
    chart.on("rendered", function () {
      if (!state.selected.size) return;
      clearTimeout(state.guardTimer);
      state.guardTimer = setTimeout(ensurePaint, 0);
    });
  }

  function applyHighlight(force) {
    if (!state.view) return false;
    var cd = getChartData();
    if (!cd || !cd.data || !cd.data.length) return false;
    var selected = state.selected;
    var selectedKey = Array.from(selected).sort().join("~");
    var dataKey = cd.data.length + "|" + (cd.data[0] && (cd.data[0].gb || cd.data[0].name) || "") +
      "|" + (cd.data[cd.data.length - 1] && (cd.data[cd.data.length - 1].gb || cd.data[cd.data.length - 1].name) || "");
    // 图层切换只改变底色，不改变行政区数量；把底色纳入比较，切换时强制重绘一次。
    var baseKey = cd.data.map(function (d) {
      var st = d.itemStyle || {};
      return (d.name || "") + "=" + (st.areaColor || "") + ":" + (st.borderColor || "");
    }).join("~");
    var sig = state.viewKey + "|" + dataKey + "|" + baseKey + "|" + selectedKey;
    if (!force && state.highlightApplied && sig === state.highlightSig) return true;
    var matches = selected.size ? computeMatches(state.view) : [];
    var ok = paintHighlight(matches);
    if (!ok) return false;
    // bindChartHover();
    state.highlightApplied = selected.size > 0;
    state.highlightSig = sig;
    return true;
  }

  function prebuildLayers() {
    if (!state.view || !state.chips || !state.chips.length) return;
    var cd = getChartData();
    if (!cd || !cd.data || !cd.data.length || !state.view.data || !state.view.data.length) {
      // 地图边界/统计值尚未真正就绪时不要留下空白图层，稍后自动补齐。
      if (state.prebuildTries < 80) {
        state.prebuildTries++;
        state.prebuildTimer = setTimeout(prebuildLayers, 200);
      }
      return;
    }
    state.prebuildTries = 0;
    var list = state.chips.slice(0, 20);
    var i = 0;
    var step = function () {
      if (!state.view) return;
      var end = Math.min(list.length, i + 4);
      for (; i < end; i++) {
        try { layerFor(keyOf(list[i])); } catch (e) {}
      }
      if (i < list.length) state.prebuildTimer = setTimeout(step, 24);
    };
    step();
  }

  function refresh() {
    var view = getView();
    if (!view) return;
    // 每次重载/刷新都按浏览器本地“当前日期”重新推算；日期或数据换了才让旧图层失效。
    NOW = new Date();
    ensurePanel(view);
    bindRoam();
    var dayKey = dateLabel(NOW);
    var localSig = state.local ? state.local.sig : "";
    if (localSig !== state.localSig) {
      // 县级农事历首次到位或换版后，旧卡片 key 可能已不存在，清掉选中态。
      state.localSig = localSig;
      state.selected.clear();
      state.calendarKey = "";
      state.calendarCache = {};
      state.chipsSig = "";
      state.highlightSig = "";
      state.highlightApplied = false;
      clearLayers();
    }
    var cdNow = getChartData();
    var dataSig = cdNow && cdNow.data && cdNow.data.length
      ? cdNow.data.length + "|" + (cdNow.data[0] && (cdNow.data[0].name || cdNow.data[0].gb) || "") +
        "|" + (cdNow.data[cdNow.data.length - 1] && (cdNow.data[cdNow.data.length - 1].name || cdNow.data[cdNow.data.length - 1].gb) || "")
      : "0";
    var dayChanged = !!state.asOfKey && state.asOfKey !== dayKey;
    if (dayChanged) {
      // 跨天刷新后旧物候期 key 已失效，必须同时清掉选中态，避免“已选但无高亮”。
      state.selected.clear();
      state.calendarKey = "";
      state.chipsSig = "";
      state.highlightSig = "";
      state.highlightApplied = false;
    }
    if (dayChanged || state.layerDataSig !== dataSig) {
      clearLayers();
      state.asOfKey = dayKey;
      state.layerDataSig = dataSig;
    }
    state.prebuildTries = 0;
    var key = view.level + "|" + view.name + "|" + (view.gb || "");
    if (key !== state.viewKey) {
      if (state.highlightRaf) { cancelAnimationFrame(state.highlightRaf); state.highlightRaf = 0; }
      state.viewKey = key;
      state.selected.clear();
      state.calendarKey = "";
      state.baseData = null;
      state.painted = null;
      state.highlightApplied = false;
      state.highlightSig = "";
      state.chipsSig = "";
      clearLayers();
    }
    state.view = view;
    renderPanel();
    renderChips();
    renderGap(view);
    renderFoot();
    renderCalendar();
    scheduleHighlight(0);
    clearTimeout(state.prebuildTimer);
    state.prebuildTimer = setTimeout(prebuildLayers, 120);
  }

  function scheduleRefresh(delay) {
    clearTimeout(state.timer);
    state.timer = setTimeout(refresh, delay == null ? 140 : delay);
  }

  function scheduleDayRefresh() {
    clearTimeout(state.dayTimer);
    var now = new Date();
    var next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 5);
    state.dayTimer = setTimeout(function () {
      scheduleRefresh(0);
      scheduleDayRefresh();
    }, Math.max(1000, next - now));
  }

  function bindLayerButtons() {
    var box = document.getElementById("mapLayer");
    if (!box || box.__pkLayerBound) return;
    box.__pkLayerBound = true;
    box.addEventListener("click", function (ev) {
      var btn = ev.target && ev.target.closest ? ev.target.closest(".layer-btn") : null;
      if (!btn) return;
      var re = function () {
        if (state.view && state.selected.size) {
          try { paintHighlight(computeMatches(state.view)); } catch (e) {}
        }
      };
      setTimeout(re, 60);
      setTimeout(re, 240);
    });
  }

  function bindOverlayResize() {
    if (window.__pkOverlayResizeBound) return;
    window.__pkOverlayResizeBound = true;
    window.addEventListener("resize", function () {
      if (!state.view) return;
      clearLayers();
      try { paintHighlight(); } catch (e) {}
    });
  }

  function bindRoam() {
    var cd = getChartData();
    if (!cd || !cd.chart || !cd.chart.on) return;
    var chart = cd.chart;
    if (chart.__pkRoamBound) return;
    chart.__pkRoamBound = true;
    chart.on("georoam", function () {
      // 高亮层是独立 canvas，先隐藏，等缩放/平移结束后按新变换重建，避免错位。
      state.roamDirty = true;
      Object.keys(state.layers).forEach(function (k) {
        state.layers[k].style.visibility = "hidden";
      });
      clearTimeout(state.roamTimer);
      state.roamTimer = setTimeout(function () {
        if (!state.view) return;
        state.roamDirty = false;
        clearLayers();
        state.prebuildTries = 0;
        if (state.selected.size) {
          try { paintHighlight(); } catch (e) {}
        }
        clearTimeout(state.prebuildTimer);
        state.prebuildTimer = setTimeout(prebuildLayers, 80);
      }, 160);
    });
  }

  function bind() {
    bindLayerButtons();
    bindOverlayResize();
    bindRoam();
    scheduleDayRefresh();
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) {
        scheduleRefresh(0);
        scheduleDayRefresh();
      }
    });
    window.addEventListener("regionselect", function () {
      // 先立即刷新一次，再用短延迟补齐异步边界数据；不再固定等 180ms。
      refresh();
      setTimeout(refresh, 160);
      setTimeout(refresh, 600);
      setTimeout(refresh, 1200);
    });
    window.addEventListener("mapready", function () { scheduleRefresh(120); });
    window.addEventListener("dataupdate", function () {
      // 版本/构建变化后重新拉县级农事历，再刷新卡片与图层。
      state.local = null;
      state.localSig = "";
      state.selected.clear();
      state.chipsSig = "";
      state.highlightSig = "";
      state.highlightApplied = false;
      clearLayers();
      loadLocal(true).then(function () { scheduleRefresh(0); });
    });
    var crumbs = document.getElementById("crumbs");
    if (crumbs && window.MutationObserver) {
      new MutationObserver(function () { scheduleRefresh(0); }).observe(crumbs, { childList: true, subtree: true, characterData: true });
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

  function loadLocal(force) {
    if (state.local && !force) return Promise.resolve(state.local);
    var p;
    if (window.NQData && typeof NQData.phenologyCounty === "function") {
      p = NQData.phenologyCounty();
    } else {
      p = fetch("data/phenology-county.json?v=1d85c87359e04b44", { cache: "no-store" }).then(function (r) {
        if (!r.ok) throw new Error("phenology HTTP " + r.status);
        return r.json();
      });
    }
    return p.then(function (data) {
      state.local = buildLocal(data || {});
      return state.local;
    }).catch(function (e) {
      console.warn("物候期 KPI：县级农事历加载失败，回退省级农事历", e);
      state.local = null;
      return null;
    });
  }

  // 县级农事历（约 2.1 MB）改为延迟加载：只有物候面板进入右侧面板可视区域（滚动到/打开物候面板）时才请求
  function ensureLocal() {
    if (state.local) return Promise.resolve(state.local);
    if (state.localPromise) return state.localPromise;
    // 行政区中心点（约 250 KB）与县级农事历一起延迟到物候面板可见后再加载，首屏不请求。
    state.localPromise = Promise.all([loadLocal(false), loadCentroids()]).then(function (rs) {
      var r = rs[0];
      state.localPromise = null;
      if (r) { try { refresh(); } catch (e) {} }
      return r;
    });
    return state.localPromise;
  }

  function watchPanel() {
    if (!state.panel || state.local || state.panelObs) return;
    var go = function () { ensureLocal(); };
    if (window.IntersectionObserver) {
      try {
        // root=viewport：同时考虑页面滚动和右侧面板滚动容器的裁剪，面板真正可见时才加载
        state.panelObs = new IntersectionObserver(function (entries) {
          for (var i = 0; i < entries.length; i++) {
            if (entries[i].isIntersecting) {
              try { state.panelObs.disconnect(); } catch (e) {}
              state.panelObs = null;
              go();
              break;
            }
          }
        }, { root: null, rootMargin: "0px", threshold: 0.01 });
        state.panelObs.observe(state.panel);
        // 兜底：部分内置浏览器/后台标签页的 IntersectionObserver 回调可能不触发，
        // 1.5 秒后仍未开始加载县级农事历则直接加载，避免永久停在参考农事历兜底卡片。
        setTimeout(function () {
          if (state.local || state.localPromise) return;
          try {
            if (state.panelObs) { state.panelObs.disconnect(); state.panelObs = null; }
          } catch (e) {}
          go();
        }, 1500);
        return;
      } catch (e) { state.panelObs = null; }
    }
    // 无 IntersectionObserver：监听右侧滚动 + 兜底定时加载
    var sc = document.getElementById("reportScroll");
    var onScroll = function () {
      if (state.local || !state.panel) return;
      var r = state.panel.getBoundingClientRect();
      var host = sc ? sc.getBoundingClientRect() : { top: 0, bottom: window.innerHeight || 900 };
      var top = Math.max(host.top, 0), bottom = Math.min(host.bottom, window.innerHeight || 900);
      if (r.top < bottom && r.bottom > top) {
        if (sc) sc.removeEventListener("scroll", onScroll);
        go();
      }
    };
    if (sc) sc.addEventListener("scroll", onScroll, { passive: true });
    setTimeout(onScroll, 300);
  }

  function init() {
    if (!document.getElementById("map") || !document.getElementById("crumbs") || !document.querySelector(".report-panel")) return false;
    // 地图还没初始化时也先挂面板骨架，避免右侧长时间空白。
    if (!state.panel) {
      var early = getView();
      if (early) { try { refresh(); } catch (e) {} }
    }
    // 物候面板不依赖地图图表初始化：地图/底图加载慢或超时，也不能让县级农事历懒加载永久停在兜底数据。
    if (!state.panel) refresh();
    bind();
    refresh();
    watchPanel();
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
    isLateStage: isLateStage,
    isActiveStage: isActiveStage,
    countryChips: countryChips,
    crops: PROV_CROPS,
    calendar: CAL,
    version: "1d85c87359e04b44",
    local: function () { return state.local; }
  };
})();






