-- The order each member chose for the work menus: the rail on a PC, the bottom bar and 더보기 on a phone.
-- No row, or null, is the default order. The app leaves out names it does not know and adds new menus last.
-- Rollback: DROP TABLE member_menus; (no other table depends on it, everyone goes back to the default)
CREATE TABLE member_menus (
  tenant_id text NOT NULL,
  member_id text NOT NULL,
  pc text[] CHECK (cardinality(pc) BETWEEN 1 AND 20),
  phone text[] CHECK (cardinality(phone) BETWEEN 1 AND 20),
  PRIMARY KEY (tenant_id,member_id),
  FOREIGN KEY (tenant_id,member_id) REFERENCES members(tenant_id,id)
);
SELECT secure_table('member_menus');
REVOKE ALL ON member_menus FROM PUBLIC;
