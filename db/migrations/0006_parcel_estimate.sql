-- 0006_parcel_estimate: mark the estimated lots (ARCHITECTURE.md §9.2; ticket 36, D25).
--
-- Forward-only. Once merged, this file is never edited.
--
-- Ticket 36 lists the 69 idle lots behind the two learning figures (tickets
-- 33 and 34) as parcels. Each is built from a figure's totals only, so it is
-- marked with the figure it came from. NULL means a synthetic demonstration
-- parcel. The app role already reads every column of parcels (0002), so no
-- new grant is needed.
ALTER TABLE parcels
  ADD COLUMN estimate_of text NULL,
  ADD CONSTRAINT parcels_estimate_of_known CHECK (estimate_of IN ('kl_idle_figure', 'ptp_idle_figure')),
  -- An estimated lot has no location: the source lists' places never enter d.LAND.
  ADD CONSTRAINT parcels_estimate_no_location CHECK (estimate_of IS NULL OR (lat IS NULL AND lng IS NULL));
