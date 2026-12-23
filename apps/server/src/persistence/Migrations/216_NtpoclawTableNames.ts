import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE INDEX IF NOT EXISTS ntpoclaw_lanes_owner_idx
    ON ntpoclaw_lane_reservations(owner_key)`;
});
