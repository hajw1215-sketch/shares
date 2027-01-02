function lineTotal(unitPrice, quantity) {
    return unitPrice * quantity;
}
function amount(menu, cart, coupon) {
    const sum = menu.reduce((n, p) => n + lineTotal(p.price, cart[p.id] || 0), 0);
    return Math.max(0, sum - (coupon ? 1000 : 0));
}
let products = [], cart = {}, coupon = false, busy = false, seq = 0, order = 0;
const el = (id) => document.getElementById(id);
const btn = (id) => el(id);
const money = (value) => '₩' + value.toLocaleString('en-US');
const pending = new Map();
let channel;
function api(payload) {
    const call = ++seq;
    return new Promise(resolve => {
        pending.set(call, resolve);
        channel.postMessage({ call, payload });
    });
}
let ko = false, idle;
const tr = (en, kr) => ko ? kr : en;
const productName = (p) => ko ? { latte: '선라이즈 라테', bread: '허니 토스트', tea: '가든 말차' }[p.id] : p.name;
function resetOrder() {
    if (busy)
        return;
    cart = {};
    coupon = false;
    el('receipt').hidden = true;
    document.querySelector('.layout').inert = false;
    el('lang').removeAttribute('disabled');
    el('notice').dataset.state = '';
    update();
    if (!automated)
        window.scrollTo(0, 0);
}
function restartTimer() {
    if (automated)
        return;
    clearTimeout(idle);
    idle = window.setTimeout(resetOrder, el('receipt').hidden ? 90000 : 15000);
}
function update() {
    restartTimer();
    el('heading').textContent = tr('Morning, sunshine.', '좋은 아침이에요.');
    el('menuTitle').textContent = tr('On the menu', '메뉴 선택');
    el('orderTitle').textContent = tr('Your order', '내 주문');
    el('totalLabel').textContent = tr('Total', '합계');
    el('clear').textContent = tr('Clear', '비우기');
    el('lang').textContent = tr('한국어', 'English');
    el('pay').textContent = busy ? tr('Sending…', '전송 중…') : tr('Place pickup order', '포장 주문하기');
    if (!el('notice').dataset.state)
        el('notice').textContent = tr('Demo orders · No charges', '체험용 주문 · 결제 없음');
    for (const p of products) {
        el('name-' + p.id).textContent = productName(p);
        const add = btn('add-' + p.id);
        add.disabled = busy || !p.available || cart[p.id] === 9;
        add.textContent = p.available ? tr('+ Add', '+ 담기') : tr('Sold out', '품절');
        add.setAttribute('aria-label', add.textContent + ' ' + productName(p));
    }
    const count = Object.values(cart).reduce((x, y) => x + y, 0);
    if (!automated && channel)
        channel.postMessage({ ordering: !!count || busy || !el('receipt').hidden });
    el('count').textContent = String(count);
    el('total').textContent = money(amount(products, cart, coupon));
    el('bag').replaceChildren();
    btn('clear').disabled = busy || !count;
    if (!count)
        el('bag').textContent = tr('Pick something from the menu.', '메뉴를 선택해 주세요.');
    for (const p of products) {
        const qty = cart[p.id];
        if (!qty)
            continue;
        const line = document.createElement('div');
        line.className = 'item';
        const label = document.createElement('span');
        label.textContent = productName(p);
        const price = document.createElement('small');
        price.textContent = money(p.price * qty);
        label.append(price);
        line.append(label);
        for (const step of [-1, 1]) {
            if (step === 1)
                line.append(document.createTextNode(String(qty)));
            const b = document.createElement('button');
            b.textContent = step === 1 ? '+' : '−';
            b.id = (step === 1 ? 'plus-' : 'minus-') + p.id;
            b.disabled = busy || step === 1 && qty === 9;
            b.setAttribute('aria-label', (step === 1 ? tr('Add ', '추가 ') : tr('Remove ', '삭제 ')) + productName(p));
            b.onclick = () => change(p.id, step);
            line.append(b);
        }
        el('bag').append(line);
    }
    el('coupon').setAttribute('aria-pressed', String(coupon));
    el('coupon').textContent = coupon ? tr('✓ ₩1,000 coupon applied', '✓ 1,000원 할인 적용') : tr('Apply ₩1,000 coupon', '1,000원 쿠폰 사용');
    btn('pay').disabled = !count || busy;
}
function change(id, step) {
    if (busy)
        return;
    cart[id] = Math.min(9, (cart[id] || 0) + step);
    if (!cart[id])
        delete cart[id];
    update();
}
el('clear').onclick = resetOrder;
el('lang').onclick = () => { ko = !ko; document.documentElement.lang = ko ? 'ko' : 'en'; update(); };
el('next').onclick = () => { resetOrder(); btn('add-latte').focus(); };
el('coupon').onclick = () => { if (!busy) {
    coupon = !coupon;
    update();
} };
let outcome = { placed: false, duplicate: false, receipt: false };
async function checkout(test) {
    if (busy || btn('pay').disabled)
        return;
    busy = true;
    update();
    const key = 'order-' + (++order);
    const total = amount(products, cart, coupon);
    const payload = { op: 'place', cart, coupon, total, key };
    const saved = await api(payload);
    const again = test ? await api(payload) : saved;
    const lookup = await api({ op: 'receipt', key });
    outcome = { placed: saved.total === total, duplicate: !!saved.number && saved.number === again.number,
        receipt: lookup.total === total && lookup.number === saved.number };
    busy = false;
    const success = outcome.placed && outcome.receipt;
    el('notice').dataset.state = success ? 'ok' : 'error';
    el('notice').textContent = success ? 'Order #' + saved.number + ' · ' + money(total) + ' · Confirmed' : 'Order rejected · Try again';
    if (success) {
        cart = {};
        coupon = false;
        if (!test) {
            el('receipt').hidden = false;
            document.querySelector('.layout').inert = true;
            btn('lang').disabled = true;
            el('number').textContent = String(saved.number).padStart(3, '0');
            el('paid').textContent = money(total) + tr(' · No charges', ' · 실제 결제 없음');
            el('doneTitle').textContent = tr('Order received', '주문이 접수됐습니다');
            el('pickup').textContent = tr('Your pickup number', '픽업 번호');
            el('next').textContent = tr('Next customer', '다음 주문');
            btn('next').focus();
        }
    }
    else
        el('notice').textContent = tr('Order unavailable. Check the basket.', '주문 실패 · 장바구니를 확인해 주세요.');
    update();
}
let transaction;
let automated = false;
el('pay').onclick = () => { transaction = checkout(automated); };
async function boot(port, test) {
    channel = port;
    automated = test;
    port.onmessage = e => {
        const resolve = pending.get(e.data.call);
        if (resolve) {
            pending.delete(e.data.call);
            resolve(e.data.reply);
        }
    };
    products = (await api({ op: 'menu' })).menu;
    for (const p of products) {
        const row = document.createElement('div');
        row.className = 'product';
        const art = document.createElement('div');
        art.className = 'art';
        const toast = p.id === 'bread', tea = p.id === 'tea';
        const fill = tea ? '#709951' : '#b96226';
        const bg = toast ? '#fae4bb' : tea ? '#cce0c1' : '#ffc988';
        const food = toast ?
            '<g transform="rotate(-14 50 50)"><rect x="20" y="20" width="61" height="65" rx="13" fill="#994319"/><rect x="20" y="14" width="61" height="65" rx="13" fill="#d98432"/><rect x="25" y="19" width="51" height="55" rx="9" fill="#ffcb63"/><path d="M32 31L69 39 33 47 69 55 35 63" fill="none" stroke="#c47518" stroke-width="5" stroke-linecap="round"/><rect x="41" y="33" width="20" height="19" rx="4" fill="#fff3bb"/></g>' :
            '<circle cx="47" cy="52" r="39" fill="#ffffed"/><circle cx="47" cy="52" r="32" fill="#eacda9"/><rect x="69" y="44" width="23" height="13" rx="6" fill="#fffce8"/><circle cx="46" cy="48" r="30" fill="#fffce8"/><circle cx="46" cy="48" r="26" fill="' + fill + '"/><g fill="#fff0cd"><path d="M46 66Q16 46 30 41Q36 39 46 51Q59 36 64 43Q70 49 46 66"/><path d="M46 48Q24 29 41 33L46 37Q53 28 58 35Q60 38 46 48"/></g>';
        art.innerHTML = '<svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice"><rect width="100" height="100" fill="' + bg + '"/><ellipse cx="51" cy="67" rx="37" ry="23" fill="#603610" opacity=".17"/>' + food + '</svg>';
        const text = document.createElement('div'), name = document.createElement('b'), price = document.createElement('div');
        name.id = 'name-' + p.id;
        name.textContent = p.name;
        price.textContent = money(p.price);
        price.className = 'price';
        text.append(name, price);
        const b = document.createElement('button');
        b.id = 'add-' + p.id;
        b.disabled = !p.available;
        b.textContent = p.available ? '+ Add' : 'Sold out';
        b.onclick = () => change(p.id, 1);
        row.append(art, text, b);
        el('menu').append(row);
    }
    update();
    if (test)
        await verify();
}
addEventListener('message', event => {
    if (event.source === parent && event.ports.length === 1)
        void boot(event.ports[0], event.data === 'test').catch(() => channel.postMessage({ error: true }));
}, { once: true });
const delay = (ms) => new Promise(done => setTimeout(done, ms));
async function verify() {
    const checks = [];
    checks.push(el('menu').children.length === 3, btn('pay').disabled, btn('add-tea').disabled);
    await delay(350);
    btn('add-latte').click();
    btn('plus-latte').click();
    btn('add-bread').click();
    checks.push(el('count').textContent === '3');
    await delay(300);
    btn('coupon').click();
    checks.push(el('coupon').getAttribute('aria-pressed') === 'true');
    await delay(350);
    const total = Number(el('total').textContent?.replace(/[^0-9]/g, ''));
    checks.push(total === 11000);
    const width = innerWidth, content = document.documentElement.scrollWidth;
    const button = btn('pay'), box = button.getBoundingClientRect();
    const center = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    checks.push(content <= width, box.width >= 120 && box.height >= 40 && center === button);
    btn('minus-latte').click();
    checks.push(el('count').textContent === '2' && amount(products, cart, coupon) === 6500);
    await delay(300);
    button.click();
    await transaction;
    checks.push(outcome.placed, outcome.duplicate, outcome.receipt && el('notice').dataset.state === 'ok');
    await delay(450);
    channel.postMessage({ result: { width, content, total, checks } });
}
