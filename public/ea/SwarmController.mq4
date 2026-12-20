//+------------------------------------------------------------------+
//| SwarmController.mq4                                              |
//| Hive Controller. Spiders file ideas. This EA is the only sender.|
//|                                                                  |
//| Paths: FileOpen names only. The linker writes hive_link.ini into |
//| MQL4/Files after it searches for this terminal. Do not hardcode  |
//| a MetaQuotes folder in this file.                                |
//+------------------------------------------------------------------+
#property copyright "Hive Controller"
#property strict
#property version   "1.11"
#property description "EA owns every order. Spiders only talk through it."

input bool   LiveApproved       = false;
input double RiskPercent        = 1.0;
input double DailyLossPercent   = 3.0;
input double MaxDrawdownPercent = 15.0;
input int    MaxTradesPerDay    = 400;
input int    MaxOpenPositions   = 30;
input int    Magic              = 770770;
input int    SlippagePoints     = 30;
input string OnlySymbol         = "XAUUSD";
input string LinkFile           = "hive_link.ini";
input string QuoteFile          = "hive_quote.csv";
input string OrderFile          = "hive_order.csv";

string g_host = "http://127.0.0.1:17842";
int    g_expectLogin = 0;
double g_dayStart = 0;
int    g_dayKey = -1;
int    g_tradesToday = 0;
double g_peak = 0;
bool   g_halt = false;
datetime g_lastBar = 0;
string g_lastOrder = "";
bool   g_warnedWeb = false;

struct SpiderNote
{
   string from;
   string to;
   string kind;
   string text;
   int    dir;
   double sl;
   double tp;
   double score;
   bool   proposal;
};

SpiderNote g_notes[8];
int g_noteCount = 0;

int OnInit()
{
   if(RiskPercent > 1.0 || DailyLossPercent > 3.0 || MaxDrawdownPercent > 15.0 || MaxTradesPerDay > 400 || MaxOpenPositions > 30)
   {
      Print("Hive EA refuses raised caps.");
      return INIT_FAILED;
   }
   g_peak = AccountEquity();
   g_dayStart = AccountEquity();
   g_dayKey = TimeDay(TimeCurrent());
   ReadLink();
   Comment("Hive EA. Data folder is this terminal. Files are relative. Host ", g_host);
   return INIT_SUCCEEDED;
}

void ReadLink()
{
   int fh = FileOpen(LinkFile, FILE_READ | FILE_TXT | FILE_ANSI);
   if(fh == INVALID_HANDLE) return;
   while(!FileIsEnding(fh))
   {
      string line = FileReadString(fh);
      int cut = StringFind(line, "=");
      if(cut < 1) continue;
      string key = StringSubstr(line, 0, cut);
      string val = StringSubstr(line, cut + 1);
      if(key == "Host" && StringLen(val) > 0) g_host = val;
      if(key == "ExpectedLogin") g_expectLogin = (int)StringToInteger(val);
   }
   FileClose(fh);
}

string Bare(string sym)
{
   string s = sym;
   StringToUpper(s);
   int n = StringLen(s);
   if(n > 6 && StringGetCharacter(s, n - 1) == 'M')
      s = StringSubstr(s, 0, n - 1);
   return s;
}

bool IsGold(string sym)
{
   string s = Bare(sym);
   return StringFind(s, "XAU") == 0 || s == "GOLD";
}

bool IsOil(string sym)
{
   string s = Bare(sym);
   return StringFind(s, "OIL") >= 0 || s == "WTI" || s == "XTIUSD" || s == "CL";
}

bool IsPair(string sym)
{
   string s = Bare(sym);
   if(StringLen(s) != 6) return false;
   for(int i = 0; i < 6; i++)
   {
      int c = StringGetCharacter(s, i);
      if(c < 'A' || c > 'Z') return false;
   }
   return true;
}

bool AllowedBook(string sym)
{
   return IsGold(sym) || IsOil(sym) || IsPair(sym);
}

bool SameBook(string a, string b)
{
   if(a == b) return true;
   if(IsGold(a) && IsGold(b)) return true;
   if(IsOil(a) && IsOil(b)) return true;
   return Bare(a) == Bare(b);
}

bool Wanted(string sym)
{
   return AllowedBook(sym);
}

void PublishQuotes()
{
   int fh = FileOpen(QuoteFile, FILE_WRITE | FILE_CSV | FILE_ANSI);
   if(fh == INVALID_HANDLE) return;
   string only = Symbol();
   if(AllowedBook(only)) WriteQuote(fh, only);
   FileClose(fh);
}

void WriteQuote(int fh, string sym)
{
   double bid = MarketInfo(sym, MODE_BID);
   double ask = MarketInfo(sym, MODE_ASK);
   if(bid <= 0 || ask < bid) return;
   FileWrite(fh, sym, (string)TimeCurrent(), DoubleToString(bid, (int)MarketInfo(sym, MODE_DIGITS)), DoubleToString(ask, (int)MarketInfo(sym, MODE_DIGITS)));
}

void PushNote(string from, string to, string kind, string text, int dir, double sl, double tp, double score, bool proposal)
{
   if(g_noteCount >= 8) return;
   g_notes[g_noteCount].from = from;
   g_notes[g_noteCount].to = to;
   g_notes[g_noteCount].kind = kind;
   g_notes[g_noteCount].text = text;
   g_notes[g_noteCount].dir = dir;
   g_notes[g_noteCount].sl = sl;
   g_notes[g_noteCount].tp = tp;
   g_notes[g_noteCount].score = score;
   g_notes[g_noteCount].proposal = proposal;
   g_noteCount++;
}

void PostMesh(string from, string to, string kind, string text)
{
   string body = "{\"from\":\"" + from + "\",\"to\":\"" + to + "\",\"kind\":\"" + kind + "\",\"text\":\"" + text + "\"}";
   char data[];
   char result[];
   string headers;
   int n = StringToCharArray(body, data, 0, WHOLE_ARRAY, CP_UTF8);
   if(n > 0) ArrayResize(data, n - 1);
   ResetLastError();
   int code = WebRequest("POST", g_host + "/mesh", "", "", 800, data, ArraySize(data), result, headers);
   if(code == -1 && GetLastError() == 4060 && !g_warnedWeb)
   {
      g_warnedWeb = true;
      Comment("MetaTrader blocked ", g_host, ". Orders do not use this link. Allow it only if you want the desk to see the notes.");
   }
}

int OnBar()
{
   datetime t = iTime(Symbol(), PERIOD_M15, 0);
   if(t == 0 || t == g_lastBar) return 0;
   g_lastBar = t;
   return 1;
}

void RunSpiders(string sym)
{
   g_noteCount = 0;
   double atr = iATR(sym, PERIOD_M15, 14, 1);
   if(atr <= 0) return;
   double c1 = iClose(sym, PERIOD_M15, 1);
   double o1 = iOpen(sym, PERIOD_M15, 1);
   double h1 = iHigh(sym, PERIOD_M15, 1);
   double l1 = iLow(sym, PERIOD_M15, 1);
   double range = MathMax(Point, h1 - l1);
   double body = MathAbs(c1 - o1);
   double upper = h1 - MathMax(o1, c1);
   double lower = MathMin(o1, c1) - l1;

   double dClose = iClose(sym, PERIOD_D1, 1);
   double dOpen20 = iClose(sym, PERIOD_D1, 20);
   double dAtr = iATR(sym, PERIOD_D1, 14, 1);
   if(dOpen20 > 0 && dAtr > 0 && (dClose - dOpen20) / dOpen20 < -0.004 && dAtr / dClose > 0.01)
      PushNote("regime", "EA", "leash", "Free-fall on the daily. EA will not open.", 0, 0, 0, 80, false);

   if(body / range < 0.12 && range > atr * 0.5)
      PushNote("doji", "EA", "leash", "Doji on the closed bar. EA will not open.", 0, 0, 0, 74, false);

   if(lower >= body * 2 && upper <= range * 0.25 && c1 >= o1)
      PushNote("hammer", "EA", "observe", "Hammer filed with the EA.", 1, l1, c1 + (c1 - l1) * 1.6, 72, true);
   if(upper >= body * 2 && lower <= range * 0.25 && c1 <= o1)
      PushNote("star", "EA", "observe", "Shooting star filed with the EA.", -1, h1, c1 - (h1 - c1) * 1.6, 72, true);

   double o2 = iOpen(sym, PERIOD_M15, 2);
   double c2 = iClose(sym, PERIOD_M15, 2);
   if(c2 < o2 && c1 > o1 && c1 >= o2 && o1 <= c2)
      PushNote("engulf", "EA", "observe", "Bullish engulfing filed with the EA.", 1, MathMin(l1, iLow(sym, PERIOD_M15, 2)), c1 + atr * 1.6, 76, true);
   if(c2 > o2 && c1 < o1 && c1 <= o2 && o1 >= c2)
      PushNote("engulf", "EA", "observe", "Bearish engulfing filed with the EA.", -1, MathMax(h1, iHigh(sym, PERIOD_M15, 2)), c1 - atr * 1.6, 76, true);

   double h3 = iHigh(sym, PERIOD_M15, 3);
   double l3 = iLow(sym, PERIOD_M15, 3);
   if(l1 > h3 && (l1 - h3) > atr * 0.15)
      PushNote("fvg", "EA", "observe", "Bullish gap filed with the EA.", 1, h3, c1 + atr * 1.6, 70, true);
   if(h1 < l3 && (l3 - h1) > atr * 0.15)
      PushNote("fvg", "EA", "observe", "Bearish gap filed with the EA.", -1, l3, c1 - atr * 1.6, 70, true);

   int buys = 0;
   int sells = 0;
   for(int i = 0; i < g_noteCount; i++)
   {
      if(!g_notes[i].proposal) continue;
      if(g_notes[i].dir > 0) buys++;
      if(g_notes[i].dir < 0) sells++;
   }
   if(buys > 0 && sells > 0)
      PushNote("swarm", "EA", "dissent", "Spiders disagree. EA keeps the only order path.", 0, 0, 0, 0, false);

   for(int j = 0; j < g_noteCount; j++)
      PostMesh(g_notes[j].from, g_notes[j].to, g_notes[j].kind, g_notes[j].text);
}

bool Vetoed()
{
   for(int i = 0; i < g_noteCount; i++)
      if(g_notes[i].kind == "leash") return true;
   return false;
}

bool PickLocal(int &dir, double &sl, double &tp, double &score, string &who)
{
   score = 0;
   dir = 0;
   for(int i = 0; i < g_noteCount; i++)
   {
      if(!g_notes[i].proposal || g_notes[i].score < score) continue;
      score = g_notes[i].score;
      dir = g_notes[i].dir;
      sl = g_notes[i].sl;
      tp = g_notes[i].tp;
      who = g_notes[i].from;
   }
   return dir != 0 && score >= 64;
}

void OnTick()
{
   PublishQuotes();
   RollDay();
   if(DrawdownHit()) return;
   ScalpMine();
   if(!IsLondon()) return;
   if(!OnBar()) return;
   string sym = Symbol();
   if(!Wanted(sym))
   {
      Comment("This chart is ", sym, ". Hive trades XAUUSD, USOIL, and currency pairs. Account currency is ", AccountCurrency(), ".");
      return;
   }
   RunSpiders(sym);
   if(DailyLossHit() || g_halt) return;
   ConsiderOrder(sym);
}

bool LoginOk()
{
   if(g_expectLogin == 0) return true;
   if(AccountNumber() == g_expectLogin) return true;
   Comment("This terminal login does not match the one saved by the linker.");
   return false;
}

void ConsiderOrder(string sym)
{
   if(!LoginOk()) return;
   if(!LiveApproved && AccountInfoInteger(ACCOUNT_TRADE_MODE) != ACCOUNT_TRADE_MODE_DEMO)
   {
      Comment("Demo only until LiveApproved is set on this EA.");
      return;
   }
   if(g_tradesToday >= MaxTradesPerDay || CountMine() >= MaxOpenPositions || SymbolHasMine(sym)) return;
   if(Vetoed()) return;

   int dir = 0;
   double sl = 0;
   double tp = 0;
   double score = 0;
   string who = "";
   string signature = "";
   if(!ReadIntent(sym, dir, sl, tp, score, who, signature))
   {
      if(!PickLocal(dir, sl, tp, score, who)) return;
      signature = "local-" + (string)g_lastBar + "-" + who;
   }
   if(signature == g_lastOrder) return;
   if(score < 64 || dir == 0) return;
   if(Execute(sym, dir, sl, tp, who)) g_lastOrder = signature;
}

bool ReadIntent(string sym, int &dir, double &sl, double &tp, double &score, string &who, string &signature)
{
   int fh = FileOpen(OrderFile, FILE_READ | FILE_CSV | FILE_ANSI | FILE_SHARE_READ);
   if(fh == INVALID_HANDLE) return false;
   string fileSym = FileReadString(fh);
   string dirS = FileReadString(fh);
   string slS = FileReadString(fh);
   string tpS = FileReadString(fh);
   string scoreS = FileReadString(fh);
   string spider = FileReadString(fh);
   FileClose(fh);
   FileDelete(OrderFile);
   if(!SameBook(fileSym, sym))
      return false;
   dir = (int)StringToInteger(dirS);
   sl = StringToDouble(slS);
   tp = StringToDouble(tpS);
   score = StringToDouble(scoreS);
   who = spider;
   signature = fileSym + dirS + slS + tpS + spider;
   PostMesh("EA", "swarm", "relay", "EA received an intent and will recheck the law before sending.");
   return dir == 1 || dir == -1;
}

int CountMine()
{
   int n = 0;
   for(int i = OrdersTotal() - 1; i >= 0; i--)
   {
      if(!OrderSelect(i, SELECT_BY_POS, MODE_TRADES)) continue;
      if(OrderMagicNumber() == Magic) n++;
   }
   return n;
}

bool SymbolHasMine(string sym)
{
   for(int i = OrdersTotal() - 1; i >= 0; i--)
   {
      if(!OrderSelect(i, SELECT_BY_POS, MODE_TRADES)) continue;
      if(OrderMagicNumber() == Magic && OrderSymbol() == sym) return true;
   }
   return false;
}

bool DrawdownHit()
{
   double eq = AccountEquity();
   if(eq > g_peak) g_peak = eq;
   if(g_peak <= 0 || g_halt) return g_halt;
   if((g_peak - eq) / g_peak < MaxDrawdownPercent / 100.0) return false;
   g_halt = true;
   Print("Hive HALT drawdown.");
   CloseMine();
   return true;
}

bool DailyLossHit()
{
   if(g_dayStart <= 0) return false;
   return (g_dayStart - AccountEquity()) / g_dayStart >= DailyLossPercent / 100.0;
}

void RollDay()
{
   int key = TimeDay(TimeCurrent());
   if(key == g_dayKey) return;
   g_dayKey = key;
   g_dayStart = AccountEquity();
   g_tradesToday = 0;
}

void CloseMine()
{
   for(int i = OrdersTotal() - 1; i >= 0; i--)
   {
      if(!OrderSelect(i, SELECT_BY_POS, MODE_TRADES)) continue;
      if(OrderMagicNumber() != Magic) continue;
      double px = (OrderType() == OP_BUY) ? MarketInfo(OrderSymbol(), MODE_BID) : MarketInfo(OrderSymbol(), MODE_ASK);
      OrderClose(OrderTicket(), OrderLots(), px, SlippagePoints, clrNONE);
   }
}

bool Execute(string sym, int dir, double sl, double tp, string who)
{
   double point = MarketInfo(sym, MODE_POINT);
   double ask = MarketInfo(sym, MODE_ASK);
   double bid = MarketInfo(sym, MODE_BID);
   if(point <= 0 || ask <= 0 || bid <= 0) return false;
   double entry = dir > 0 ? ask : bid;
   double move = MathMax((ask - bid) * 2.0, 10 * point);
   double tickVal = MarketInfo(sym, MODE_TICKVALUE);
   double tickSize = MarketInfo(sym, MODE_TICKSIZE);
   double minLot = MarketInfo(sym, MODE_MINLOT);
   double step = MarketInfo(sym, MODE_LOTSTEP);
   if(minLot <= 0) minLot = 0.01;
   if(step <= 0) step = 0.01;
   double lots = minLot;
   double perLot = 0;
   if(tickVal > 0 && tickSize > 0)
   {
      perLot = (move / tickSize) * tickVal;
      if(perLot > 0) lots = 0.25 / perLot;
   }
   else Print("Hive has no tick value on ", sym, ". Sending the minimum lot.");
   double marginPerLot = MarketInfo(sym, MODE_MARGINREQUIRED);
   if(marginPerLot > 0 && lots * marginPerLot > AccountFreeMargin())
      lots = AccountFreeMargin() / marginPerLot * 0.98;
   lots = MathFloor(lots / step) * step;
   if(lots < minLot) lots = minLot;
   int digits = (int)MarketInfo(sym, MODE_DIGITS);
   double spread = ask - bid;
   if(spread < point) spread = point;
   double level = MathMax(MarketInfo(sym, MODE_STOPLEVEL), MarketInfo(sym, MODE_FREEZELEVEL)) * point;
   double minDist = level + point;
   if(minDist < 10 * point) minDist = 10 * point;
   double unit = 0;
   if(perLot > 0 && move > 0) unit = perLot / move;
   double riskMove = minDist;
   if(unit > 0 && lots > 0)
   {
      double wanted = 0.25 / (lots * unit);
      if(wanted > riskMove) riskMove = wanted;
   }
   int cmd = dir > 0 ? OP_BUY : OP_SELL;
   if(dir > 0)
   {
      sl = NormalizeDouble(bid - riskMove, digits);
      tp = NormalizeDouble(ask + MathMax(riskMove * 4.0, minDist), digits);
   }
   else
   {
      sl = NormalizeDouble(ask + riskMove, digits);
      tp = NormalizeDouble(bid - MathMax(riskMove * 4.0, minDist), digits);
   }

   int ticket = OrderSend(sym, cmd, lots, entry, SlippagePoints, sl, tp, "Hive:" + who, Magic, 0, clrNONE);
   if(ticket < 0 && GetLastError() == 130)
   {
      if(dir > 0)
      {
         sl = NormalizeDouble(bid - (spread + riskMove), digits);
         tp = NormalizeDouble(ask + (spread + riskMove) * 4.0, digits);
      }
      else
      {
         sl = NormalizeDouble(ask + (spread + riskMove), digits);
         tp = NormalizeDouble(bid - (spread + riskMove) * 4.0, digits);
      }
      ticket = OrderSend(sym, cmd, lots, entry, SlippagePoints, sl, tp, "Hive:" + who, Magic, 0, clrNONE);
   }
   if(ticket < 0)
   {
      Print("Hive OrderSend failed ", GetLastError(), " spread ", DoubleToString(spread, digits), " sl ", DoubleToString(sl, digits), " tp ", DoubleToString(tp, digits));
      PostMesh("EA", "swarm", "leash", "Broker refused the order. Spiders were not given a retry.");
      return false;
   }
   g_tradesToday++;
   PostMesh("EA", "swarm", "relay", "EA sent the order. A loser is cut at £0.25. A winner is allowed to reach £1.");
   return true;
}

bool IsLondon()
{
   datetime gmt = TimeGMT();
   int year = TimeYear(gmt);
   datetime bstStart = LastSunday(year, 3);
   datetime bstEnd = LastSunday(year, 10);
   int offset = (gmt >= bstStart && gmt < bstEnd) ? 3600 : 0;
   datetime lon = gmt + offset;
   int dow = TimeDayOfWeek(lon);
   if(dow == 0 || dow == 6) return false;
   int mins = TimeHour(lon) * 60 + TimeMinute(lon);
   return mins >= 8 * 60 && mins < 16 * 60 + 30;
}

datetime LastSunday(int year, int month)
{
   int dim = 31;
   if(month == 4 || month == 6 || month == 9 || month == 11) dim = 30;
   if(month == 2) dim = (year % 4 == 0 && (year % 100 != 0 || year % 400 == 0)) ? 29 : 28;
   datetime last = StrToTime(StringFormat("%04d.%02d.%02d 01:00", year, month, dim));
   int dow = TimeDayOfWeek(last);
   return last - dow * 86400;
}

void ScalpMine()
{
   if(!IsLondon())
   {
      CloseMine();
      return;
   }
   for(int i = OrdersTotal() - 1; i >= 0; i--)
   {
      if(!OrderSelect(i, SELECT_BY_POS, MODE_TRADES)) continue;
      if(OrderMagicNumber() != Magic) continue;
      string sym = OrderSymbol();
      double bid = MarketInfo(sym, MODE_BID);
      double ask = MarketInfo(sym, MODE_ASK);
      double spread = ask - bid;
      double profit = OrderProfit() + OrderSwap() + OrderCommission();
      bool cut = profit >= 1.00;
      if(TimeCurrent() - OrderOpenTime() >= 15 * 60 && profit <= 0) cut = true;
      if(!cut) continue;
      double px = (OrderType() == OP_BUY) ? bid : ask;
      OrderClose(OrderTicket(), OrderLots(), px, SlippagePoints, clrNONE);
   }
}
