#!/usr/bin/env bash
# TableServe Waiter — live end-to-end API verification with curl.
# Drives the exact endpoints the Android app uses, against a TableServe cloud.
# Needs a cloud: local throwaway copy on :8110 (default) or the live VPS:
#   TS_BASE_URL=http://72.61.115.120:8110 bash scripts/verify-api.sh
# Local copy:  mkdir -p /tmp/ts-local && cp -r ~/workspace/tableserve/server /tmp/ts-local/
#              cp ~/workspace/tableserve/package.json /tmp/ts-local/
#              ln -sfn ~/workspace/tableserve/node_modules /tmp/ts-local/node_modules
#              cd /tmp/ts-local && PORT=8110 node server/index.js
# Exits non-zero on any failure. Uses a fresh table order each run; the local
# cloud is throwaway data, so paid test orders there are harmless.
set -euo pipefail
BASE="${TS_BASE_URL:-http://127.0.0.1:8110}"
PASS=0; FAIL=0
ok()   { PASS=$((PASS+1)); echo "PASS  $1"; }
bad()  { FAIL=$((FAIL+1)); echo "FAIL  $1  $2"; }
jqget() { python3 -c "import sys,json;d=json.load(sys.stdin);print($1)" 2>/dev/null; }

echo "== live API flow at $BASE =="

HEALTH=$(curl -s -m 15 "$BASE/api/health")
echo "$HEALTH" | grep -q '"ok":true' && ok "health" || bad "health" "$HEALTH"

# Wrong password -> 401
CODE=$(curl -s -o /dev/null -w "%{http_code}" -m 15 -X POST "$BASE/api/r/spice-house/auth/login" -H 'Content-Type: application/json' -d '{"username":"waiter1","password":"nope"}')
[ "$CODE" = "401" ] && ok "wrong password -> 401" || bad "wrong password -> 401" "code=$CODE"

TOKEN=$(curl -s -m 15 -X POST "$BASE/api/r/spice-house/auth/login" -H 'Content-Type: application/json' -d '{"username":"waiter1","password":"waiter123"}' | jqget "d['token']")
[ -n "$TOKEN" ] && [ "$TOKEN" != "None" ] && ok "waiter1 login" || bad "waiter1 login" "no token"

# Token bound to its restaurant: spice-house token at lahore-grill -> 403
CODE=$(curl -s -o /dev/null -w "%{http_code}" -m 15 "$BASE/api/r/lahore-grill/floor" -H "Authorization: Bearer $TOKEN")
[ "$CODE" = "403" ] && ok "token rejected at another restaurant (403)" || bad "token rejected at another restaurant" "code=$CODE"

# Menu: 26 dishes, Spice House
N=$(curl -s -m 15 "$BASE/api/r/spice-house/menu" | jqget "len(d['dishes'])")
[ "$N" = "26" ] && ok "menu has 26 dishes" || bad "menu has 26 dishes" "got $N"

# Floor scoping: waiter1 sees only T01-T04
CODES=$(curl -s -m 15 "$BASE/api/r/spice-house/floor" -H "Authorization: Bearer $TOKEN" | jqget "sorted([t['code'] for t in d])")
[ "$CODES" = "['T01', 'T02', 'T03', 'T04']" ] && ok "waiter1 floor is T01-T04 only" || bad "waiter1 floor scoping" "got $CODES"

# KDS is cook-only: waiter -> 403
CODE=$(curl -s -o /dev/null -w "%{http_code}" -m 15 "$BASE/api/r/spice-house/kds" -H "Authorization: Bearer $TOKEN")
[ "$CODE" = "403" ] && ok "waiter cannot open KDS (403)" || bad "waiter cannot open KDS" "code=$CODE"

# Take an order on T02 (Reel flow): Paneer Tikka + Veg Biryani + Fresh Lime
ORDER=$(curl -s -m 15 -X POST "$BASE/api/r/spice-house/orders" -H 'Content-Type: application/json' \
  -d '{"tableCode":"T02","items":[{"dishId":1,"qty":1,"size":"Regular"},{"dishId":10,"qty":1,"size":"Regular"},{"dishId":19,"qty":1,"size":"Regular"}],"guestName":"WaiterAppTest"}')
OID=$(echo "$ORDER" | jqget "d['id']")
SUB=$(echo "$ORDER" | jqget "d['subtotal']")
[ "$SUB" = "1750" ] && ok "order subtotal 850+650+250 = 1750" || bad "order subtotal" "got $SUB (order=$ORDER)"
[ -n "$OID" ] && [ "$OID" != "None" ] && ok "order created (id $OID)" || bad "order created" "$ORDER"

# Floor shows T02 Ordered
ST=$(curl -s -m 15 "$BASE/api/r/spice-house/floor" -H "Authorization: Bearer $TOKEN" | jqget "[t['status'] for t in d if t['code']=='T02'][0]")
[ "$ST" = "Ordered" ] && ok "T02 floor status Ordered" || bad "T02 floor status" "got $ST"

# Waiter marks Ready then Served on their own table
S=$(curl -s -m 15 -X PATCH "$BASE/api/r/spice-house/orders/$OID/status" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{"status":"Ready"}' | jqget "d['status']")
[ "$S" = "Ready" ] && ok "order -> Ready" || bad "order -> Ready" "got $S"
S=$(curl -s -m 15 -X PATCH "$BASE/api/r/spice-house/orders/$OID/status" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{"status":"Served"}' | jqget "d['status']")
[ "$S" = "Served" ] && ok "order -> Served" || bad "order -> Served" "got $S"

# Scoping on writes: waiter1 must NOT touch waiter2's table (T07)
OID7=$(curl -s -m 15 -X POST "$BASE/api/r/spice-house/orders" -H 'Content-Type: application/json' -d '{"tableCode":"T07","items":[{"dishId":19,"qty":1,"size":"Regular"}]}' | jqget "d['id']")
CODE=$(curl -s -o /dev/null -w "%{http_code}" -m 15 -X PATCH "$BASE/api/r/spice-house/orders/$OID7/status" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{"status":"Ready"}')
[ "$CODE" = "403" ] && ok "waiter1 cannot change waiter2's order (403)" || bad "waiter1 cannot change waiter2's order" "code=$CODE"
CODE=$(curl -s -o /dev/null -w "%{http_code}" -m 15 -X POST "$BASE/api/r/spice-house/bills" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d "{\"orderId\":$OID7,\"splitType\":\"equal\",\"people\":1,\"paymentMethod\":\"Cash\"}")
[ "$CODE" = "403" ] && ok "waiter1 cannot bill waiter2's order (403)" || bad "waiter1 cannot bill waiter2's order" "code=$CODE"

# Call waiter: guest posts a call for T02, waiter sees / acknowledges / resolves it
CALL=$(curl -s -m 15 -X POST "$BASE/api/r/spice-house/calls" -H 'Content-Type: application/json' -d '{"tableCode":"T02"}')
CID=$(echo "$CALL" | jqget "d['id']")
[ -n "$CID" ] && [ "$CID" != "None" ] && ok "guest call created (id $CID)" || bad "guest call created" "$CALL"
SEEN=$(curl -s -m 15 "$BASE/api/r/spice-house/calls" -H "Authorization: Bearer $TOKEN" | jqget "any(c['id']==$CID for c in d)")
[ "$SEEN" = "True" ] && ok "waiter sees the T02 call" || bad "waiter sees the T02 call" "not listed"
curl -s -m 15 -X PATCH "$BASE/api/r/spice-house/calls/$CID" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{"status":"acknowledged"}' > /dev/null
curl -s -m 15 -X PATCH "$BASE/api/r/spice-house/calls/$CID" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{"status":"resolved"}' > /dev/null
SEEN=$(curl -s -m 15 "$BASE/api/r/spice-house/calls" -H "Authorization: Bearer $TOKEN" | jqget "any(c['id']==$CID for c in d)")
[ "$SEEN" = "False" ] && ok "call resolved, no longer listed" || bad "call resolved" "still listed"

# Bill: equal split 2 people, 10% tip, Cash -> 1750 + 175 = 1925 -> [962, 963]
BILL=$(curl -s -m 15 -X POST "$BASE/api/r/spice-house/bills" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d "{\"orderId\":$OID,\"splitType\":\"equal\",\"people\":2,\"tipPct\":10,\"paymentMethod\":\"Cash\"}")
TOT=$(echo "$BILL" | jqget "d['total']")
SPLIT=$(echo "$BILL" | jqget "[s['amount'] for s in d['split_details']]")
RC=$(echo "$BILL" | jqget "d['receipt_no']")
[ "$TOT" = "1925" ] && ok "bill total 1925" || bad "bill total" "got $TOT ($BILL)"
[ "$SPLIT" = "[962, 963]" ] && ok "bill equal split [962, 963]" || bad "bill equal split" "got $SPLIT"
RC_TOT=$(curl -s -m 15 "$BASE/api/r/spice-house/receipt/$RC" | jqget "d['total']")
[ "$RC_TOT" = "1925" ] && ok "receipt fetch by number ($RC)" || bad "receipt fetch" "got $RC_TOT"

# By-item split: T03, 1x Fresh Lime, P1 pays all
OID2=$(curl -s -m 15 -X POST "$BASE/api/r/spice-house/orders" -H 'Content-Type: application/json' -d '{"tableCode":"T03","items":[{"dishId":19,"qty":1,"size":"Regular"}]}' | jqget "d['id']")
ITEM2=$(curl -s -m 15 "$BASE/api/r/spice-house/table/T03/orders" -H "Authorization: Bearer $TOKEN" | jqget "d[0]['items'][0]['id']")
BILL2=$(curl -s -m 15 -X POST "$BASE/api/r/spice-house/bills" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d "{\"orderId\":$OID2,\"splitType\":\"by-item\",\"people\":2,\"assignments\":[{\"itemId\":$ITEM2,\"person\":1}],\"tipPct\":0,\"paymentMethod\":\"EasyPaisa\"}")
SPLIT2=$(echo "$BILL2" | jqget "[s['amount'] for s in d['split_details']]")
[ "$SPLIT2" = "[250, 0]" ] && ok "by-item split [250, 0]" || bad "by-item split" "got $SPLIT2 ($BILL2)"

# Custom split must add up -> 400, then a correct one succeeds
OID3=$(curl -s -m 15 -X POST "$BASE/api/r/spice-house/orders" -H 'Content-Type: application/json' -d '{"tableCode":"T04","items":[{"dishId":19,"qty":1,"size":"Regular"}]}' | jqget "d['id']")
CODE=$(curl -s -o /dev/null -w "%{http_code}" -m 15 -X POST "$BASE/api/r/spice-house/bills" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d "{\"orderId\":$OID3,\"splitType\":\"custom\",\"people\":2,\"customAmounts\":[100,100],\"paymentMethod\":\"Cash\"}")
[ "$CODE" = "400" ] && ok "custom split must add up (400)" || bad "custom split must add up" "code=$CODE"
TOT3=$(curl -s -m 15 -X POST "$BASE/api/r/spice-house/bills" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d "{\"orderId\":$OID3,\"splitType\":\"custom\",\"people\":2,\"customAmounts\":[150,100],\"paymentMethod\":\"JazzCash\"}" | jqget "d['total']")
[ "$TOT3" = "250" ] && ok "custom split [150, 100] paid" || bad "custom split paid" "got $TOT3"

# Waiter dashboard: workload only, no money
DASH=$(curl -s -m 15 "$BASE/api/r/spice-house/admin/dashboard" -H "Authorization: Bearer $TOKEN")
if echo "$DASH" | python3 -c "import sys,json; d=json.load(sys.stdin); sys.exit(0 if ('open_orders' in d and 'today_sales' not in d) else 1)"; then
  ok "dashboard hides money from waiters (open_orders only)"
else
  bad "dashboard hides money from waiters" "$DASH"
fi

echo "== RESULT: $PASS passed, $FAIL failed =="
[ "$FAIL" -gt 0 ] && exit 1
exit 0
