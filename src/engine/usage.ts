import { tally } from "../core/usage.ts";
import type { ListedStore } from "../storage/store.ts";
import { accountsOf, inventory } from "./move.ts";

/** Cộng kích thước mọi file backup trong kho. Trong thư mục đó có thể có thứ khác của người dùng, không tính. */
export const measure = async (s: ListedStore) => tally((await inventory(s, [...(await accountsOf(s)), "_logs", "_index"])).values());
