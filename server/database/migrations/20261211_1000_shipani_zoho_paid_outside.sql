-- Owner: Shipani. Close the "paid directly in Zoho Books" loophole.
-- A bill that Finance pays straight in Zoho (the old purchase-based way) is recorded in Claritas as a
-- ZOHO_DIRECT payment: an advance paid before baling. Later bales only cover it – FIFO never pays it again.

ALTER TABLE payments
  MODIFY basis ENUM('FIFO','EXCEPTION','SMALL_LOT','PURCHASE_BASED','ZOHO_DIRECT') NOT NULL;
