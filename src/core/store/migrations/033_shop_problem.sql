-- Why a shop's status isn't 'active' (ShopProblem in domain.ts). Null: fine, or marked by an older version.
ALTER TABLE shops ADD COLUMN problem TEXT;
