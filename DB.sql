CREATE DATABASE rent;

\connect rent


-- Создание таблиц
CREATE TABLE rooms (
    room_no SERIAL PRIMARY KEY,
    address character(60) NOT NULL,
    square integer NOT NULL,
    price numeric(6,2) NOT NULL
);

CREATE TABLE renters (
    renter_no SERIAL PRIMARY KEY,
    name character(60) NOT NULL,
    address character(60) NOT NULL
);

CREATE TABLE agreements (
    agreement_no SERIAL PRIMARY KEY,
    date_start TIMESTAMP NOT NULL,
    date_end TIMESTAMP,
    room_no integer 
    REFERENCES rooms(room_no) ON DELETE CASCADE,
    renter_no integer 
    REFERENCES renters(renter_no) ON DELETE CASCADE
);

CREATE EXTENSION IF NOT EXISTS btree_gist;
ALTER TABLE agreements
ADD CONSTRAINT no_overlap
EXCLUDE USING gist (
    room_no WITH =,
    tsrange(date_start, date_end, '[)') WITH &&
);


-- Заполнение таблиц

WITH
    cities AS (
        SELECT unnest(ARRAY[
            'Minsk', 'Grodno', 'Brest', 'Gomel', 
            'Mogilev', 'Vitebsk', 'Baranovichi', 'Bobruisk', 
            'Orsha', 'Pinsk'
        ]) AS city
    ),
    streets AS (
        SELECT unnest(ARRAY[
            'Lenin', 'Sovetskaya', 'Oktyabrskaya', 'Partizanskaya', 'Kosmonavtov',
            'Nezavisimosti', 'Pobeda', 'Truda', 'Gagarin', 'Yubileinaya',
            'Shkolnaya', 'Zelenaya', 'Sportivnaya', 'Molodezhnaya', 'Tsentralnaya'
        ]) AS street
    ),
    houses AS (
        SELECT generate_series(1,10) AS house_no
    ),
    addr_list1 AS (
        SELECT city || ', st. ' || street || ', h. ' || house_no AS address,
        row_number() OVER () AS rn
        FROM cities
        CROSS JOIN streets
        CROSS JOIN houses
        LIMIT 150
    )
INSERT INTO rooms (
    address, square, price
)
SELECT
    a.address,
    (20 + (g % 80)),
    CAST (200 + (g % 800) AS numeric(6,2))
FROM addr_list1 a
CROSS JOIN generate_series(1,1) g;

WITH
    names AS (
        SELECT unnest(ARRAY[
            'Yuri', 'Anton', 'Alexey', 'Andrey',
            'Nikolai', 'Stanislav', 'Yaroslav', 'Maxim',
            'Viktor', 'Nikita'
        ]) AS name
    ),
    surnames AS (
        SELECT unnest(ARRAY[
            'Shapovalovich', 'Kurmyako', 'Staromoytov',
            'Kirpichev', 'Sidelov', 'Tarkovich', 'Liteev',
            'Barinov', 'Shtolin', 'Lynchman'
        ]) AS surname
    ),
    patronymics AS (
        SELECT unnest(ARRAY[
            'Andreevich', 'Maksimovich', 'Nikolaevich', 'Stanislavovich',
            'Yurievich', 'Viktorovich', 'Alekseevich', 'Artemovich',
            'Mikhailovich', 'Yaroslavovich'
        ]) AS patronic
    ),
    fio_list AS (
        SELECT name || ' ' || surname || ' ' || patronic AS fio,
        row_number() OVER () AS rn 
        FROM names 
        CROSS JOIN surnames
        CROSS JOIN patronymics
        LIMIT 150
    ),
    cities AS (
        SELECT unnest(ARRAY[
            'Minsk', 'Grodno', 'Brest', 'Gomel', 
            'Mogilev', 'Vitebsk', 'Baranovichi', 'Bobruisk', 
            'Orsha', 'Pinsk'
        ]) AS city
    ),
    streets AS (
        SELECT unnest(ARRAY[
            'Davydova', 'Fonovaya', 'Khatunina', 'Troitskaya',
            'Tsentralnaya', 'Volynskaya', 'Koltsevaya', 'Sentyabrskaya',
            'Zamorkina', 'Toropykina'
        ]) AS street
    ),
    houses AS (
        SELECT generate_series(1,10) AS house_no
    ),
    addr_list2 AS (
        SELECT city || ', st. ' || street || ', h. ' || house_no AS address,
        row_number() OVER () AS rn 
    FROM cities
    CROSS JOIN streets
    CROSS JOIN houses
    LIMIT 150
    )
INSERT INTO renters (
    name, address
)
SELECT 
    f.fio, 
    a.address
FROM fio_list f
JOIN addr_list2 a ON f.rn = a.rn;

WITH
    dates AS (
        WITH RECURSIVE rdates AS (
            SELECT 
                1 AS id,
                DATE '2025-01-01' AS date_start,
                DATE '2025-01-01' + 1 AS date_end
            UNION ALL
            SELECT rd.id + 1,
                rd.date_end + (rd.id % 7),
                rd.date_end + ((rd.id % 7) + (rd.id % 30) + 1)
            FROM rdates rd
            WHERE rd.id < 15000
        )
        SELECT *
        FROM rdates
    ),
    pairs AS (
        SELECT
        r.room_no,
        rt.renter_no,
        row_number() OVER () AS rn
        FROM
        rooms r
        CROSS JOIN renters rt
    )
INSERT INTO agreements (
    date_start,
    date_end,
    room_no,
    renter_no
)
SELECT
    d.date_start,
    d.date_end,
    p.room_no,
    p.renter_no 
FROM dates d
JOIN pairs p ON d.id = p.rn
LIMIT 15000;


-- Создание функций

CREATE OR REPLACE FUNCTION renter_agr(renter_id integer)
RETURNS TABLE (
    renter_no integer,
    name character(60),
    address character(60)
) AS $$
BEGIN
    RETURN QUERY
    SELECT 
        r.renter_no,
        r.name,
        r.address
    FROM renters r
    WHERE r.renter_no = $1;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION total_price()
RETURNS TABLE (
    room_no integer,
    address character(60),
    amount numeric(12,2)
) AS $$
BEGIN
    RETURN QUERY
    SELECT 
        r.room_no,
        r.address,
        SUM(r.price * (ag.date_end::DATE - ag.date_start::DATE))::numeric(12,2)
    FROM rooms r
    JOIN agreements ag ON r.room_no = ag.room_no
    WHERE ag.date_end IS NOT NULL
    GROUP BY r.room_no, r.address;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION free_rooms(date_s DATE, date_e DATE)
RETURNS TABLE (
    room_no integer,
    address character(60),
    square integer,
    price numeric(6,2)
) AS $$
BEGIN
    RETURN QUERY
    SELECT r.room_no, r.address, r.square, r.price
    FROM rooms r
    LEFT JOIN agreements a 
           ON r.room_no = a.room_no
          AND daterange(a.date_start::DATE, a.date_end::DATE, '[]') && daterange($1, $2, '[]')
    WHERE a.agreement_no IS NULL;
END;
$$ LANGUAGE plpgsql;