-- KAVIS | Hastane ID tabanli vaka eslestirme
-- 21.12.2026

-- Yeni vaka kaydinda hastane ID'sini otomatik belirle.
CREATE OR REPLACE FUNCTION public.set_case_hastane_id()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = 'public', 'pg_temp'
AS $$
DECLARE
    matched_id bigint;
BEGIN
    IF NEW.hastane_id IS NOT NULL THEN
        RETURN NEW;
    END IF;

    SELECT h.id INTO matched_id
    FROM public.hastaneler h
    WHERE lower(btrim(h.ad)) =
          lower(btrim(NEW.merkez_hastane))
    LIMIT 1;

    IF matched_id IS NULL THEN
        SELECT e.hastane_id INTO matched_id
        FROM public.hastane_ad_eslestirmeleri e
        WHERE lower(btrim(e.kaynak_ad)) =
              lower(btrim(NEW.merkez_hastane))
        LIMIT 1;
    END IF;

    NEW.hastane_id := matched_id;
    RETURN NEW;
END;
$$;

-- Tetikleyiciyi tekrar calistirilabilir sekilde tanimla.
DROP TRIGGER IF EXISTS trg_set_case_hastane_id
ON public.kapaklar;

CREATE TRIGGER trg_set_case_hastane_id
BEFORE INSERT ON public.kapaklar
FOR EACH ROW
EXECUTE FUNCTION public.set_case_hastane_id();

-- Aylik gerceklesen vaka sayilarini hastane ID'siyle hesapla.
CREATE OR REPLACE VIEW public.v_hastane_aylik_gerceklesmeler AS
SELECT
    k.hastane_id,
    date_trunc(
        'month',
        k.vaka_tarihi::timestamp with time zone
    )::date AS donem,
    COUNT(*)::integer AS gerceklesen
FROM public.kapaklar AS k
WHERE k.hastane_id IS NOT NULL
GROUP BY
    k.hastane_id,
    date_trunc(
        'month',
        k.vaka_tarihi::timestamp with time zone
    )::date;
    