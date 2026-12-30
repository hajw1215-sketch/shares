static class LayoutRule {
    public static int Content(int canvas, int padding) {
        return checked((canvas - (2 * padding)));
    }
    public static int Check() {
        int passed = 0;
        if ((long)Content(1920, 96) * 900 / 1600 + 2 * 96 == 1164) ++passed;
        if ((long)Content(1080, 60) * 1080 / 1080 + 2 * 60 == 1080) ++passed;
        if ((long)Content(1200, 0) * 900 / 1600 + 2 * 0 == 675) ++passed;
        if ((long)Content(2560, 128) * 1000 / 1600 + 2 * 128 == 1696) ++passed;
        if ((long)Content(720, 48) * 800 / 480 + 2 * 48 == 1136) ++passed;
        if ((long)Content(1200, 72) * 1600 / 900 + 2 * 72 == 2021) ++passed;
        if ((long)Content(1920, 96) * 1080 / 1920 + 2 * 96 == 1164) ++passed;
        if ((long)Content(480, 24) * 640 / 480 + 2 * 24 == 624) ++passed;
        if ((long)Content(1080, 0) * 1280 / 720 + 2 * 0 == 1920) ++passed;
        if ((long)Content(800, 40) * 300 / 401 + 2 * 40 == 618) ++passed;
        if ((long)Content(3840, 120) * 1080 / 1920 + 2 * 120 == 2265) ++passed;
        if ((long)Content(1920, 48) * 300 / 300 + 2 * 48 == 1920) ++passed;
        if ((long)Content(1024, 12) * 800 / 1400 + 2 * 12 == 595) ++passed;
        if ((long)Content(1920, 0) * 200 / 350 + 2 * 0 == 1097) ++passed;
        if ((long)Content(1280, 80) * 600 / 960 + 2 * 80 == 860) ++passed;
        if ((long)Content(1920, 96) * 720 / 1280 + 2 * 96 == 1164) ++passed;
        return passed;
    }
}
