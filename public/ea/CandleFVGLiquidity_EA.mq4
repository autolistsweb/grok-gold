//+------------------------------------------------------------------+
//|              CandleFVGLiquidity_EA.mq4                           |
//|     Candlestick + FVG + liquidity. A touched zone can trade.     |
//+------------------------------------------------------------------+
#property copyright "QuantitativeAlpha (adapted for MT4)"
#property link      ""
#property version   "1.01"
#property strict

input bool   EnableEngulfing       = true;
input bool   EnablePinBar          = true;
input bool   EnableDoji            = true;
input bool   EnableHammer          = true;
input double MinBodyRatio          = 0.7;
input int    PatternLookback       = 50;
input bool   EnableFVG             = true;
input double FVG_MinGapPercent     = 40.0;
input bool   FVG_UseBody           = false;
input int    FVG_MaxStored         = 50;
input int    FVG_ExtensionBars     = 100;
input bool   EnableLiquidity       = true;
input int    Liquidity_Lookback    = 15;
input int    Volume_Lookback       = 1000;
input double Liquidity_Threshold   = 7.0;
input int    Liquidity_MaxZones    = 50;
input int    MinConfluenceScore    = 2;
input bool   RequireFVGTouch       = true;
input bool   RequireLiquidityTouch = false;
input double RiskPercent           = 1.0;
input int    StopLoss_Pips         = 50;
input int    TakeProfit_Pips       = 100;
input int    MagicNumber           = 202601;
input bool   ShowVisuals           = true;
input bool   EnableAlerts          = true;
input bool   EnableNotifications   = false;
input color  BullishColor          = clrLime;
input color  BearishColor          = clrRed;
input color  FVG_Color             = clrBlue;
input color  Liquidity_Color       = clrOrange;

struct FVGZone
{
   datetime time;
   double   top;
   double   bottom;
   bool     isBullish;
   bool     active;
   string   name;
};

struct LiquidityZone
{
   datetime time;
   double   price;
   double   size;
   bool     isSupport;
   double   volumeStrength;
   bool     active;
   string   name;
};

FVGZone        fvgZones[];
LiquidityZone  liqZones[];
int            fvgCount = 0;
int            liqCount = 0;
datetime       lastBarTime = 0;
datetime       g_coolUntil = 0;
double         g_stop = 0;
double         g_target = 0;
double         g_entry = 0;
bool           g_armed = false;
int            g_lossBuy = 0;
int            g_lossSell = 0;

double PipSize()
{
   if(Digits == 3 || Digits == 5) return(Point * 10.0);
   return(Point);
}

double StopDistance()
{
   double spread = MarketInfo(Symbol(), MODE_SPREAD) * Point;
   double level = MarketInfo(Symbol(), MODE_STOPLEVEL) * Point;
   double unit = PipSize();
   if(Bid > 100.0) unit = Point * 10.0;
   double dist = StopLoss_Pips * unit;
   double floor = spread + level + (5 * Point);
   if(Bid > 100.0 && floor < 2.0) floor = 2.0;
   if(dist < floor) dist = floor;
   return(dist);
}

bool HasOrder()
{
   for(int i = OrdersTotal() - 1; i >= 0; i--)
   {
      if(!OrderSelect(i, SELECT_BY_POS, MODE_TRADES)) continue;
      if(OrderMagicNumber() == MagicNumber && OrderSymbol() == Symbol()) return(true);
   }
   return(false);
}

int OnInit()
{
   ArrayResize(fvgZones, FVG_MaxStored);
   ArrayResize(liqZones, Liquidity_MaxZones);
   Print("CandleFVGLiquidity ready on ", Symbol(),
         ". Tick value ", DoubleToString(MarketInfo(Symbol(), MODE_TICKVALUE), 2),
         ". Stops are watched by the expert so the tester does not abort.");
   return(INIT_SUCCEEDED);
}

void OnDeinit(const int reason)
{
   for(int i = ObjectsTotal() - 1; i >= 0; i--)
   {
      string name = ObjectName(i);
      if(StringFind(name, "FVG_") == 0 || StringFind(name, "LIQ_") == 0 || StringFind(name, "SIGNAL_") == 0)
         ObjectDelete(0, name);
   }
}

bool BullEngulf(int shift)
{
   if(!EnableEngulfing || shift + 1 >= Bars) return(false);
   return(Close[shift] > Open[shift] && Close[shift + 1] < Open[shift + 1] &&
          Close[shift] >= Open[shift + 1] && Open[shift] <= Close[shift + 1]);
}

bool BearEngulf(int shift)
{
   if(!EnableEngulfing || shift + 1 >= Bars) return(false);
   return(Close[shift] < Open[shift] && Close[shift + 1] > Open[shift + 1] &&
          Close[shift] <= Open[shift + 1] && Open[shift] >= Close[shift + 1]);
}

bool Hammer(int shift)
{
   if((!EnableHammer && !EnablePinBar) || shift >= Bars) return(false);
   double body = MathAbs(Close[shift] - Open[shift]);
   double range = High[shift] - Low[shift];
   if(range <= Point) return(false);
   double lower = MathMin(Open[shift], Close[shift]) - Low[shift];
   double upper = High[shift] - MathMax(Open[shift], Close[shift]);
   return(lower >= range * 0.5 && upper <= range * 0.25 && body <= range * MinBodyRatio);
}

bool Star(int shift)
{
   if((!EnableHammer && !EnablePinBar) || shift >= Bars) return(false);
   double body = MathAbs(Close[shift] - Open[shift]);
   double range = High[shift] - Low[shift];
   if(range <= Point) return(false);
   double lower = MathMin(Open[shift], Close[shift]) - Low[shift];
   double upper = High[shift] - MathMax(Open[shift], Close[shift]);
   return(upper >= range * 0.5 && lower <= range * 0.25 && body <= range * MinBodyRatio);
}

bool IsDoji(int shift)
{
   if(!EnableDoji || shift >= Bars) return(false);
   double range = High[shift] - Low[shift];
   if(range <= Point) return(false);
   return(MathAbs(Close[shift] - Open[shift]) <= range * (1.0 - MinBodyRatio));
}

void DetectFVG(int shift)
{
   if(shift < 1 || shift + 2 >= Bars || fvgCount >= FVG_MaxStored) return;
   double candleSize = FVG_UseBody ? MathAbs(Close[shift + 1] - Open[shift + 1]) : High[shift + 1] - Low[shift + 1];
   double minGap = candleSize * (FVG_MinGapPercent / 100.0);

   if(Low[shift] > High[shift + 2] && (Low[shift] - High[shift + 2]) >= minGap)
   {
      fvgZones[fvgCount].time = Time[shift + 2];
      fvgZones[fvgCount].top = Low[shift];
      fvgZones[fvgCount].bottom = High[shift + 2];
      fvgZones[fvgCount].isBullish = true;
      fvgZones[fvgCount].active = true;
      fvgZones[fvgCount].name = "FVG_BULL_" + IntegerToString(fvgCount);
      if(ShowVisuals) DrawFVGZone(fvgZones[fvgCount]);
      fvgCount++;
      return;
   }
   if(High[shift] < Low[shift + 2] && (Low[shift + 2] - High[shift]) >= minGap && fvgCount < FVG_MaxStored)
   {
      fvgZones[fvgCount].time = Time[shift + 2];
      fvgZones[fvgCount].top = Low[shift + 2];
      fvgZones[fvgCount].bottom = High[shift];
      fvgZones[fvgCount].isBullish = false;
      fvgZones[fvgCount].active = true;
      fvgZones[fvgCount].name = "FVG_BEAR_" + IntegerToString(fvgCount);
      if(ShowVisuals) DrawFVGZone(fvgZones[fvgCount]);
      fvgCount++;
   }
}

void DrawFVGZone(FVGZone &zone)
{
   if(ObjectFind(0, zone.name) >= 0) ObjectDelete(0, zone.name);
   ObjectCreate(0, zone.name, OBJ_RECTANGLE, 0, zone.time, zone.top, Time[0] + Period() * 60 * FVG_ExtensionBars, zone.bottom);
   color zoneColor = zone.isBullish ? FVG_Color : BearishColor;
   ObjectSetInteger(0, zone.name, OBJPROP_BGCOLOR, zoneColor);
   ObjectSetInteger(0, zone.name, OBJPROP_COLOR, zoneColor);
   ObjectSetInteger(0, zone.name, OBJPROP_BACK, true);
   ObjectSetInteger(0, zone.name, OBJPROP_SELECTABLE, false);
}

bool PriceInZone(double top, double bottom, int shift)
{
   return(High[shift] >= bottom && Low[shift] <= top);
}

bool TouchedFVG(bool wantBull, int shift)
{
   for(int i = 0; i < fvgCount; i++)
   {
      if(!fvgZones[i].active || fvgZones[i].isBullish != wantBull) continue;
      if(PriceInZone(fvgZones[i].top, fvgZones[i].bottom, shift)) return(true);
   }
   return(false);
}

void ConsumeFVG(bool wantBull, int shift)
{
   for(int i = 0; i < fvgCount; i++)
   {
      if(!fvgZones[i].active || fvgZones[i].isBullish != wantBull) continue;
      if(!PriceInZone(fvgZones[i].top, fvgZones[i].bottom, shift)) continue;
      fvgZones[i].active = false;
   }
}

void DetectLiquidity(int shift)
{
   if(shift < 1 || shift + Liquidity_Lookback >= Bars || liqCount >= Liquidity_MaxZones) return;
   int bars = MathMin(Volume_Lookback, Bars - shift);
   if(bars < 2) return;
   double currentVol = (double)Volume[shift];
   double peak = 0;
   for(int i = 0; i < bars; i++)
      if(Volume[shift + i] > peak) peak = Volume[shift + i];
   double normVol = peak > 0 ? (currentVol / peak) * 10.0 : 1.0;
   if(normVol < Liquidity_Threshold) return;

   int highestBar = iHighest(NULL, 0, MODE_HIGH, Liquidity_Lookback, shift);
   int lowestBar = iLowest(NULL, 0, MODE_LOW, Liquidity_Lookback, shift);
   double avgRange = 0;
   for(int j = 0; j < Liquidity_Lookback; j++)
      avgRange += High[shift + j] - Low[shift + j];
   avgRange /= Liquidity_Lookback;

   if(shift == highestBar && High[shift] > High[shift + 1])
   {
      liqZones[liqCount].time = Time[shift];
      liqZones[liqCount].price = High[shift];
      liqZones[liqCount].size = avgRange / 2.0;
      liqZones[liqCount].isSupport = false;
      liqZones[liqCount].volumeStrength = normVol;
      liqZones[liqCount].active = true;
      liqZones[liqCount].name = "LIQ_RES_" + IntegerToString(liqCount);
      if(ShowVisuals) DrawLiquidityZone(liqZones[liqCount]);
      liqCount++;
   }
   if(liqCount >= Liquidity_MaxZones) return;
   if(shift == lowestBar && Low[shift] < Low[shift + 1])
   {
      liqZones[liqCount].time = Time[shift];
      liqZones[liqCount].price = Low[shift];
      liqZones[liqCount].size = avgRange / 2.0;
      liqZones[liqCount].isSupport = true;
      liqZones[liqCount].volumeStrength = normVol;
      liqZones[liqCount].active = true;
      liqZones[liqCount].name = "LIQ_SUP_" + IntegerToString(liqCount);
      if(ShowVisuals) DrawLiquidityZone(liqZones[liqCount]);
      liqCount++;
   }
}

void DrawLiquidityZone(LiquidityZone &zone)
{
   if(ObjectFind(0, zone.name) >= 0) ObjectDelete(0, zone.name);
   double top = zone.isSupport ? zone.price : zone.price + zone.size;
   double bottom = zone.isSupport ? zone.price - zone.size : zone.price;
   ObjectCreate(0, zone.name, OBJ_RECTANGLE, 0, zone.time, top, Time[0] + Period() * 60 * 50, bottom);
   ObjectSetInteger(0, zone.name, OBJPROP_BGCOLOR, Liquidity_Color);
   ObjectSetInteger(0, zone.name, OBJPROP_COLOR, zone.isSupport ? BullishColor : BearishColor);
   ObjectSetInteger(0, zone.name, OBJPROP_STYLE, STYLE_DASH);
   ObjectSetInteger(0, zone.name, OBJPROP_BACK, true);
}

bool TouchedLiquidity(bool wantSupport, int shift)
{
   for(int i = 0; i < liqCount; i++)
   {
      if(!liqZones[i].active || liqZones[i].isSupport != wantSupport) continue;
      double top = liqZones[i].isSupport ? liqZones[i].price : liqZones[i].price + liqZones[i].size;
      double bottom = liqZones[i].isSupport ? liqZones[i].price - liqZones[i].size : liqZones[i].price;
      if(PriceInZone(top, bottom, shift)) return(true);
   }
   return(false);
}

bool GenerateSignal(int shift, bool &isBuy, double &entry, double &sl, double &tp)
{
   if(shift < 4 || shift >= Bars || IsDoji(shift)) return(false);
   if(Time[0] < g_coolUntil) return(false);
   bool rising = Close[shift] > Close[shift + 3];
   bool falling = Close[shift] < Close[shift + 3];
   bool fvgBuy = EnableFVG && TouchedFVG(true, shift);
   bool fvgSell = EnableFVG && TouchedFVG(false, shift);
   bool liqBuy = EnableLiquidity && TouchedLiquidity(true, shift);
   bool liqSell = EnableLiquidity && TouchedLiquidity(false, shift);

   bool buyOk = rising && (fvgBuy || liqBuy);
   bool sellOk = falling && (fvgSell || liqSell);
   if(falling && g_lossBuy >= 2) g_lossBuy = 0;
   if(rising && g_lossSell >= 2) g_lossSell = 0;
   if(g_lossBuy >= 2) buyOk = false;
   if(g_lossSell >= 2) sellOk = false;
   if(RequireFVGTouch && fvgCount > 0) { buyOk = buyOk && fvgBuy; sellOk = sellOk && fvgSell; }
   if(RequireLiquidityTouch && liqCount > 0) { buyOk = buyOk && liqBuy; sellOk = sellOk && liqSell; }
   if(!buyOk && !sellOk) return(false);

   isBuy = buyOk;
   entry = isBuy ? Ask : Bid;
   double range = 0;
   int counted = 0;
   for(int i = shift; i < shift + 8 && i < Bars; i++)
   {
      range += High[i] - Low[i];
      counted++;
   }
   if(counted > 0) range /= counted;
   double dist = MathMax(StopDistance(), range);
   if(Bid > 100.0 && dist < 8.0) dist = 8.0;
   double target = dist * 2.0;
   if(isBuy) { sl = entry - dist; tp = entry + target; }
   else { sl = entry + dist; tp = entry - target; }
   return(true);
}

bool ExecuteTrade(bool isBuy, double entry, double sl, double tp)
{
   if(HasOrder()) return(false);
   double slDist = MathAbs(entry - sl);
   double tickVal = MarketInfo(Symbol(), MODE_TICKVALUE);
   double tickSize = MarketInfo(Symbol(), MODE_TICKSIZE);
   double lots = MarketInfo(Symbol(), MODE_MINLOT);
   if(tickVal > 0 && tickSize > 0 && slDist > 0)
   {
      double risk = AccountBalance() * RiskPercent / 100.0;
      lots = risk / ((slDist / tickSize) * tickVal);
   }
   double minLot = MarketInfo(Symbol(), MODE_MINLOT);
   double step = MarketInfo(Symbol(), MODE_LOTSTEP);
   if(step <= 0) step = minLot;
   lots = MathFloor(lots / step) * step;
   if(lots < minLot) lots = minLot;
   double maxLot = MarketInfo(Symbol(), MODE_MAXLOT);
   if(maxLot > 0 && lots > maxLot) lots = maxLot;
   lots = NormalizeDouble(lots, 2);

   int digits = (int)MarketInfo(Symbol(), MODE_DIGITS);
   sl = NormalizeDouble(sl, digits);
   tp = NormalizeDouble(tp, digits);
   entry = NormalizeDouble(entry, digits);
   int type = isBuy ? OP_BUY : OP_SELL;
   int ticket = OrderSend(Symbol(), type, lots, entry, 30, 0, 0, "CandleFVG", MagicNumber, 0, isBuy ? clrGreen : clrRed);
   if(ticket < 0)
   {
      Print("OrderSend failed ", GetLastError(), " on ", Symbol(), " lots ", lots);
      return(false);
   }
   g_stop = sl;
   g_target = tp;
   g_entry = entry;
   g_armed = false;
   g_coolUntil = Time[0] + Period() * 60 * 4;
   ConsumeFVG(isBuy, 1);
   Print("Order ", ticket, " ", (isBuy ? "buy " : "sell "), lots, " ", Symbol(), " at ", entry,
         " stop ", DoubleToString(sl, digits), " target ", DoubleToString(tp, digits));
   return(true);
}

void CloseAtMarket()
{
   for(int i = OrdersTotal() - 1; i >= 0; i--)
   {
      if(!OrderSelect(i, SELECT_BY_POS, MODE_TRADES)) continue;
      if(OrderMagicNumber() != MagicNumber || OrderSymbol() != Symbol()) continue;
      bool buy = OrderType() == OP_BUY;
      double openPrice = OrderOpenPrice();
      double price = buy ? Bid : Ask;
      bool lost = buy ? (price < openPrice) : (price > openPrice);
      if(!OrderClose(OrderTicket(), OrderLots(), price, 30, clrNONE))
         Print("OrderClose failed ", GetLastError());
      else if(lost)
      {
         if(buy) g_lossBuy++; else g_lossSell++;
         g_coolUntil = Time[0] + Period() * 60 * 12;
         if(g_lossBuy >= 2 || g_lossSell >= 2)
            Print("Two losses. That direction waits for the trend to turn.");
      }
      else
      {
         if(buy) g_lossBuy = 0; else g_lossSell = 0;
      }
   }
   g_stop = 0;
   g_target = 0;
   g_entry = 0;
   g_armed = false;
}

void ManageOpen()
{
   if(g_stop == 0 && g_target == 0) return;
   for(int i = OrdersTotal() - 1; i >= 0; i--)
   {
      if(!OrderSelect(i, SELECT_BY_POS, MODE_TRADES)) continue;
      if(OrderMagicNumber() != MagicNumber || OrderSymbol() != Symbol()) continue;
      bool buy = OrderType() == OP_BUY;
      double price = buy ? Bid : Ask;
      double favor = buy ? price - g_entry : g_entry - price;
      if(!g_armed && g_entry > 0 && favor >= MathAbs(g_entry - g_stop))
      {
         g_stop = g_entry;
         g_armed = true;
         Print("Stop moved to the entry.");
      }
      bool hitStop = buy ? (g_stop > 0 && price <= g_stop) : (g_stop > 0 && price >= g_stop);
      bool hitTarget = buy ? (g_target > 0 && price >= g_target) : (g_target > 0 && price <= g_target);
      if(hitStop || hitTarget)
      {
         Print(hitTarget ? "Target reached." : "Stop reached.");
         CloseAtMarket();
      }
      return;
   }
}

void DrawSignalArrow(bool isBuy, double price)
{
   string arrowName = "SIGNAL_" + IntegerToString((int)Time[0]);
   if(ObjectFind(0, arrowName) >= 0) ObjectDelete(0, arrowName);
   ObjectCreate(0, arrowName, OBJ_ARROW, 0, Time[0], price);
   ObjectSetInteger(0, arrowName, OBJPROP_ARROWCODE, isBuy ? 233 : 234);
   ObjectSetInteger(0, arrowName, OBJPROP_COLOR, isBuy ? BullishColor : BearishColor);
}

void OnTick()
{
   if(Bars < 30) return;
   ManageOpen();
   if(Time[0] == lastBarTime) return;
   lastBarTime = Time[0];

   int shift = 1;
   if(EnableFVG)
      for(int i = 1; i <= 3 && i + 2 < Bars; i++)
         DetectFVG(i);
   if(EnableLiquidity)
      for(int i = 1; i <= 3 && i + Liquidity_Lookback < Bars; i++)
         DetectLiquidity(i);

   bool isBuy;
   double entry, sl, tp;
   if(!GenerateSignal(shift, isBuy, entry, sl, tp)) return;
   if(ShowVisuals) DrawSignalArrow(isBuy, isBuy ? Low[shift] : High[shift]);
   if(EnableAlerts) Alert("CandleFVG ", (isBuy ? "BUY " : "SELL "), Symbol());
   ExecuteTrade(isBuy, entry, sl, tp);
}
