async function api(path, method = "GET", body = null) {
    const opts = { method, headers: {} };
    if (body) {
        opts.headers["Content-Type"] = "application/json";
        opts.body = JSON.stringify(body);
    }
    const resp = await fetch(`/api${path}`, opts);
    return resp.json();
}

const out = document.getElementById("output");

function print(obj) {
    out.textContent = JSON.stringify(obj, null, 2);
}

async function loadIncome() {
    print(await api("/income"));
}

async function loadFreeRooms() {
    print(await api("/rooms/free-next-month"));
}

async function createIndex() {
    print(await api("/rooms/index", "POST"));
}

async function addFeature(event) {
    event.preventDefault();
    const roomNo = +document.getElementById("roomFeatureNo").value;
    const feature = document.getElementById("roomFeatureValue").value;
    print(await api(`/rooms/${roomNo}/feature`, "POST", { feature }));
}

async function createAgreement(event) {
    event.preventDefault();
    const room_no = +document.getElementById("agRoomNo").value;
    const renter_no = +document.getElementById("agRenterNo").value;
    const date_start = document.getElementById("agStart").value;
    const date_end = document.getElementById("agEnd").value;

    print(await api("/agreement", "POST", {
        room_no, renter_no, date_start, date_end
    }));
}
