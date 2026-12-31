import { sync } from "./sync";
import { roles } from "./roles";
import { rooms } from "./control";
import { relayRooms } from "./relay";
import type { Chapter } from "./chapter";
const dispatches = [
  "管制室より。2人の信号を受信。最初の区画から避難を開始してください。",
  "通路の照明が復旧。次の区画でゲートの制御盤を確認してください。",
  "制御盤に接続。中央区画から、もうひとつの信号を受信しました。",
  "中央区画が復旧。残る2区画のどちらかを救助すると、第1章クリアです。",
  "第1章クリア。管制は復旧しました。残る区画からも応答があります。",
  "全区画の避難を確認。管制室との通信が完全に復旧しました。",
];

const messages = [
  "対岸と通信がつながりました。向かいの通路の扉を開けてください。",
  "通路が開通。次の区画では足元の感圧板に注目。",
  "物資の搬入路に到着。通路に荷物が残っています。",
  "連携を確認。残る2区画のどちらかを救助すると、第2章クリアです。",
  "第2章クリア。残る区画からも救助信号が届いています。",
  "全区画からの脱出を確認。ふたりの協力で救助が完了しました。",
];
export const campaign: Chapter[] = [
  {
    number: 1,
    code: "CONTROL",
    rooms,
    name: "管制復旧",
    required: rooms.slice(0, 3).map((r) => r.stage.id),
    minimum: 4,
    messages: dispatches,
  },
  {
    number: 2,
    code: "RELAY",
    name: "お互いを助ける",
    rooms: relayRooms,
    required: relayRooms.slice(0, 3).map((r) => r.stage.id),
    minimum: 4,
    messages,
  },
  roles,
  sync,
];
