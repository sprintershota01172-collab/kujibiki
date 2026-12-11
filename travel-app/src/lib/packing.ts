import type { PackingCategory } from './types';

export interface PackingSuggestion {
  name: string;
  category: PackingCategory;
  qty: number;
}

/**
 * 旅行先（国内/海外）・日数・気温から初期の持ち物リストを提案する。
 * @param nights 宿泊数
 * @param avgMaxTemp 予報の平均最高気温（不明なら null）
 */
export function suggestPacking(opts: { international: boolean; nights: number; avgMaxTemp: number | null; rainy: boolean }): PackingSuggestion[] {
  const { international, nights, avgMaxTemp, rainy } = opts;
  const clothesN = Math.max(1, Math.min(nights + 1, 5));
  const list: PackingSuggestion[] = [];
  const add = (name: string, category: PackingCategory, qty = 1) => list.push({ name, category, qty });

  if (international) {
    add('パスポート', 'passport');
    add('パスポートのコピー（別保管）', 'passport');
    add('eチケット控え', 'ticket');
    add('ESTA・ビザ等の入国書類', 'ticket');
    add('海外旅行保険の証書', 'valuables');
    add('現地通貨', 'wallet');
    add('変換プラグ', 'charger');
    add('海外用SIM / eSIM・Wi-Fiルーター', 'phone');
  } else {
    add('航空券・乗車券', 'ticket');
    add('身分証明書', 'valuables');
    add('健康保険証', 'valuables');
  }
  add('財布', 'wallet');
  add('現金', 'wallet');
  add('クレジットカード', 'card');
  add('予備のクレジットカード', 'card');
  add('スマートフォン', 'phone');
  add('スマートフォン充電器', 'charger');
  add('モバイルバッテリー', 'charger');
  add('イヤホン', 'charger');

  add('下着', 'clothes', clothesN);
  add('靴下', 'clothes', clothesN);
  add('トップス', 'clothes', clothesN);
  add('ボトムス', 'clothes', Math.max(1, Math.ceil(clothesN / 2)));
  add('パジャマ', 'clothes');
  if (avgMaxTemp !== null && avgMaxTemp < 12) {
    add('防寒アウター', 'clothes');
    add('手袋・マフラー', 'clothes');
  } else if (avgMaxTemp !== null && avgMaxTemp >= 26) {
    add('日焼け止め', 'toiletries');
    add('サングラス', 'other');
    add('帽子', 'clothes');
  } else {
    add('羽織りもの', 'clothes');
  }
  if (rainy) add('折りたたみ傘', 'other');

  add('歯ブラシ・歯磨き粉', 'toiletries');
  add('スキンケア用品', 'toiletries');
  add('メイク用品', 'toiletries');
  add('コンタクト・メガネ', 'toiletries');
  add('常備薬', 'medicine');
  add('酔い止め', 'medicine');
  add('絆創膏', 'medicine');
  if (nights >= 4) add('洗濯用品', 'other');
  add('エコバッグ', 'other');
  add('ウェットティッシュ', 'other');
  if (international && nights >= 3) add('機内用ネックピロー', 'other');
  return list;
}
