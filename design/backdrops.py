"""Bake the original multilayer panoramas. Runtime uses only the resulting small WebP files.
    python -m pip install Pillow numpy opencv-python
    python design/backdrops.py [lobby district shrine foundry]
"""
from pathlib import Path
import sys, random, math
import numpy as np
import cv2
from PIL import Image, ImageDraw, ImageFont

dest = Path(__file__).resolve().parents[1] / 'public' / 'scenes'
dest.mkdir(exist_ok=True, parents=True)
W,H = 2560,1440
X,Y = np.meshgrid(np.arange(W,dtype=np.float32)/W,np.arange(H,dtype=np.float32)/H)
def seed(n):
    random.seed(n)
    np.random.seed(n)
def r(a=0,b=1): return random.uniform(a,b)
def ri(a,b): return random.randint(a,b)
def choice(seq): return random.choice(seq)
def vec(*args): return np.asarray(args,dtype=np.float32)
def mix(a,b,u): return a + (b-a)*np.clip(u,0,1)[...,None]
def tint(u,*rgb): return u[...,None]*vec(*rgb)
def glow(x,y,rx,ry):
    return np.exp(-np.square((X-x)/rx)-np.square((Y-y)/ry))
def noise(cols,rows):
    return cv2.resize(np.random.rand(rows,cols).astype('f'),(W,H),interpolation=cv2.INTER_CUBIC)
def fbm(size=4,layers=9,rough=.59):
    n,amp=0,1
    for i in range(layers):
        n+=noise(int(size*1.7*2**i),int(size*2**i))*amp
        amp*=rough
    return (n-n.min())/(n.max()-n.min())
def cloud(size):
    base=fbm(size)
    warp1=fbm(3,7)
    warp2=fbm(3,7)
    return cv2.remap(base,(X+.20*warp1)*W,(Y+.24*warp2)*H,interpolation=cv2.INTER_LINEAR,borderMode=cv2.BORDER_REFLECT)
def image(a):
    return Image.fromarray(np.clip(a,0,255).astype('uint8'))
def save(a,name):
    a*=1.-.42*(np.square((X-.5)*1.75)+np.square((Y-.49)*1.32))[...,None]
    a+=tint(np.random.normal(size=(H,W)).astype('f'),2.1,2.0,2.3)
    image(a).save(dest/(name+'.webp'),quality=91,method=6)
    print(name,'baked')
def bloom(a,k=1):
    w=np.maximum(0.,a-80)
    for blur,strength in [(3,.6),(14,.71),(48,.54)]:
        lo=cv2.resize(w,(W//4,H//4),interpolation=cv2.INTER_AREA)
        a+=cv2.resize(cv2.GaussianBlur(lo,(0,0),blur/4),(W,H))*strength*k
    return a
def city(canvas,layer,top,bottom,base,side,colors,center=True,brightness=1):
    im=image(canvas)
    d=ImageDraw.Draw(im)
    x=-20
    index=0
    while x<W:
        width=ri(18,65)*(layer+1)
        factor=abs((x+width*.5)/W-.5)*2
        y=int(H*(r(top,bottom)-(.23*factor if center else 0)))
        y=max(45,y)
        yb=int(H*r(.86,1.01))
        sidew=int(width*r(.09,.45))
        tone=ri(-4,4)
        front=tuple(max(0,s+tone) for s in base)
        shadow=tuple(max(0,s+tone) for s in side)
        color=choice(colors)
        lit=tuple(int(c*brightness) for c in color)
        pale=tuple(int(c*.3*brightness) for c in color)
        d.rectangle([x,y,x+width,yb],front)
        d.rectangle([x,y,x+sidew,yb],shadow)
        d.rectangle([x+sidew,y,x+sidew+1,yb],pale)
        w=x+sidew+2
        if r()<.6:
            for j in range(ri(1,4)):
                xx=ri(x,x+width-7)
                d.rectangle([xx,y-ri(7,20)*(layer+1),xx+ri(6,18),y+2],shadow)
        if r()<.34:
            xx=x+ri(0,width)
            h=ri(20,85)*(layer+1)
            d.line([xx,y-h,xx,y],shadow,max(1,layer*2))
            d.line([xx,y-h,xx,y-h+4],(220,55,39),2)
            for j in range(h//22):
                d.line([xx-6,y-22*j,xx+6,y-22*j],front,2)
        if r()<.38:
            d.line([x-2,y+5,x+width+1,y+5],lit,ri(1,3))
            d.line([x,y+12,x+width,y+12],pale,1)
            d.line([x+width-1,y+5,x+width-1,y+ri(14,160)],lit,ri(1,4))
        floor=ri(6,11)*(layer+1)
        step=ri(3,8)*(layer+1)
        strip=r()
        for yy in range(y+floor,yb,floor):
            if r()<.23:
                d.rectangle([x,yy-2,x+width,yy],shadow)
            if r()<.47: continue
            cx=w
            if strip>.76:
                if r()<.33: d.line([cx, yy, x+width-2,yy],pale if r()<.95 else lit,ri(1,4))
                continue
            for xx in range(cx,x+width-step,step):
                if r()<.55:continue
                power=r(.21,.67) if r()<.94 else 1.2
                ink=tuple(int(c*power) for c in (lit if r()<.91 else choice(colors)))
                d.rectangle([xx,yy,xx+max(1,step-ri(2,6)),yy+ri(1,4)*(layer+1)],ink)
        if layer>=1 and r()<.44:
            sx=ri(x+3,max(x+3,x+width-18))
            sh=int(r(.05,.24)*H)
            d.rectangle([sx,y+9,sx+5,y+sh],lit)
            d.line([sx+9,y+10,sx+9,y+sh],lit,2)
        if layer==2 and width>95 and r()<.5:
            ax=x+width-45
            ay=y+ri(40,110)
            d.rectangle([ax-5,ay-5,ax+42,ay+182],shadow,outline=pale,width=2)
            for j in range(4):
                tx,ty=ax+9,ay+j*39+5
                d.line([tx,ty,tx+10,ty+5,tx+21,ty],lit,4)
                d.line([tx+10,ty+5,tx+10,ty+25,tx+15,ty+22],lit,4)
                d.line([tx-4,ty+15,tx+24,ty+15],lit,3)
        x+=max(18,width+ri(-18,36))
        index+=1
    return np.asarray(im).astype('f')

def lobby():
    seed(198)
    gas=cloud(4)
    mesh=fbm(12,7,.68)
    line=X+Y*.175-.591
    clouds=(.45 + gas**2*1.89)*(.66+.66*mesh)
    radiance=glow(.19,.52,.29,.48)+glow(.85,.49,.29,.44)
    hot=mix(vec(239,68,21),vec(15,135,222),line*15+.47)
    a=vec(6,8,16)+tint(gas,11,14,19)+hot*(radiance*clouds*.97)[...,None]
    a=city(a,0,.49,.68,(21,27,35),(17,19,28),[(115,155,175),(45,83,154),(211,84,48)],True,.43)*.65+a*.35
    a=city(a,1,.66,.86,(16,19,23),(10,13,25),[(92,120,164),(232,116,48)],True,.65)*.6+a*.4
    a+=hot*(np.maximum(0,clouds-.61)*radiance*.83)[...,None]
    # Blade cuts converging on the slanted split, layered into the smoke.
    accents=Image.new('L',(W,H))
    d=ImageDraw.Draw(accents)
    for j in range(104):
        xx=r(-.3,1.3)
        yy=r(-.24,1.)
        w=r(.002,.065) if j<18 else r(.0003,.002)
        sx=xx-r(.11,.41)
        value=ri(8,68) if j<20 else ri(29,255)
        d.polygon([(xx*W,yy*H),(sx*W,(yy+(xx-sx)*2.46)*H),((sx+w)*W,(yy+(xx-sx)*2.46)*H),((xx+w*.5)*W,yy*H)],value)
    alpha=np.asarray(accents).astype('f')/255
    a+=hot*(alpha*(mesh+.22)*(.3+.8*radiance))[...,None]
    a*=((.49+.51*radiance)*(1.-.6*glow(.48,.37,.125,.52)))[...,None]
    # Distressed ash specks and broken diagonal highlights.
    d=Image.new('L',(W,H))
    marks=ImageDraw.Draw(d)
    for i in range(3300):
        x=ri(0,W)
        y=ri(45,H)
        length=1+r()**6*22
        w=ri(1,4)
        marks.polygon([(x,y),(x+length,y-length*1.4),(x+w,y+1)],ri(40,240))
    a+=hot*(np.asarray(d).astype('f')/255*radiance*1.28)[...,None]
    a=bloom(a,.2)
    save(a,'lobby')

def district():
    seed(34)
    fog=cloud(4)
    a=mix(vec(9,13,44),vec(155,70,111),Y*1.66)
    a+=tint(fog-.46,67,51,92)
    a+=tint(glow(.5,.47,.3,.22),142,75,37)
    sun=np.square((X-.50)*W)+np.square((Y-.423)*H)
    strip=np.where((Y>.42)&((Y*83)%1 < (Y-.416)*5),.34,1.).astype('f')
    a+=tint((sun<190**2)*strip,115,104,35)+tint(glow(.5,.43,.122,.2),116,48,38)
    a*=1.-np.maximum(0,fog-.52)[...,None]*.43
    for j,cols in enumerate([((90,67,105),(78,53,83)),((42,42,75),(30,30,50)),((20,23,44),(15,17,34))]):
        a=city(a,j,.50+.052*j,.58+.07*j,*cols,[(48,225,255),(242,91,84),(231,188,151),(77,121,238)],True,.59+.16*j)
        a+=tint(glow(.49,.56,.41,.171)*(.25+fog),74-j*17,30,19)
        a+=tint(glow(.79,.47,.19,.17)*(.22+fog),5,21,35)
    a+=tint(glow(.18,.63,.29,.11)*fog,0,87,155)
    a+=tint(glow(.75,.6,.24,.15)*fog,0,46,93)
    im=image(a)
    d=ImageDraw.Draw(im)
    for x in [394,2166]:
        y=ri(567,660)
        d.polygon([(x-36,1120),(x-16,y),(x+11,y),(x+39,1120)],(21,19,36))
        d.rectangle([x-18,y+14,x+16,y+16],(255,92,57))
        d.line([x-9,y+11,x-9,1090],(82,168,210),3)
    for y in [877,922]:
        d.rectangle([0,y,W,y+20],(23,20,35))
        d.line([0,y,W,y],(170,74,75),3)
        for x in range(0,W,36):
            d.rectangle([x,y+8,x+25,y+11],choice([(255,155,113),(57,57,83),(97,118,176)]))
    for x in range(0,W,66):
        d.line([x,938,x+49,913,x,892],(12,13,26),5)
        for xx in [394,2166]:
            if abs(x-xx)<370: d.line([x,900,xx,647],(24,19,34),3)
    a=bloom(np.asarray(im).astype('f'),.33)
    a+=tint(glow(.4,.64,.4,.07)*fog,50,19,55)
    a*=.87
    save(a,'district')

def shrine():
    seed(82)
    fog=cloud(3)
    a=mix(vec(8,20,46),vec(127,181,213),Y*1.4)+tint(fog-.49,60,51,75)
    a+=tint(glow(.526,.341,.16,.24),61,66,76)
    moon=np.square((X-.527)*W)+np.square((Y-.34)*H)
    a+=tint((moon<149**2)*(1.2-.44*fog),111,130,93)
    a+=tint(glow(.45,.51,.45,.1),91,35,24)
    tex=fbm(16,7)
    for k in range(5):
        base=.379+k*.078
        line=np.zeros(W,dtype='f')
        for sz in [9,21,61,151,477]:
            wave=np.interp(np.arange(W),np.linspace(0,W,sz),np.random.uniform(-1,1,sz))
            line+=wave*.14*(8/sz)**.69
        line+=base-.131*np.abs(X[0]-.5)*2
        line+=np.exp(-((X[0]-.514)/.13)**2)*.14
        height=Y-line
        stone=vec(68,95,148)*(1-.2*k)+tint(fog-.5,43,41,46)
        snow=(tex+.14)*np.maximum(0,1-(height+tex*.082)*8)
        stone+=tint(snow,118,137,145)
        a=mix(a,stone,(height>0).astype('f'))
        a+=tint(glow(.5,base+.09,.6,.07)*fog,53,80,89)
    im=image(a)
    d=ImageDraw.Draw(im)
    eaves=(12,20,38)
    for x in [600,2070]:
        y=834 if x==600 else 762
        d.line([x,y-311,x,y-561],eaves,5)
        for j in range(6):
            w=171-j*16
            yy=y-69*j
            d.rectangle([x-w//2,yy-50,x+w//2,yy+128],(31,38,60))
            for k in range(-4,5):
                dx=x+k*(w//10)
                d.rectangle([dx,yy+18,dx+6,yy+39],choice([(255,138,69),(55,52,68)]))
            d.polygon([(x-w,yy-45),(x-int(.76*w),yy-30),(x,yy-79),(x+int(.76*w),yy-30),(x+w,yy-45),(x+int(.82*w),yy-4),(x-w//2,yy+5),(x-int(.89*w),yy)],eaves)
            d.line([x-w,yy-45,x-int(.76*w),yy-30,x,yy-79,x+int(.76*w),yy-30,x+w,yy-45],(135,177,208),7)
    for i in range(140):
        x=ri(0,W)
        y=ri(870,1080)
        h=int(ri(68,380)*(.32+abs(x/W-.5)*1.7))
        d.line([x,y-h,x,y],eaves,4)
        for j in range(18):
            w=h*.147*(j+2)/20
            yy=y-h+h*j*.047
            d.polygon([(x-w,yy+w),(x,yy-10),(x+w,yy+w*.92),(x,yy+w*.7)],eaves)
    # A lone gate silhouetted in the valley.
    x,y=1330,808
    for dx in [-137,137]:
        d.line([x+dx,y+134,x+int(dx*.91),y-170],(78,36,39),22)
        d.line([x+dx+4,y+134,x+int(dx*.91)+4,y-170],(191,62,41),4)
    d.rectangle([x-178,y-114,x+178,y-100],(96,51,50))
    d.line([x-202,y-175,x-153,y-160,x+155,y-160,x+202,y-175],(24,17,29),25)
    a=bloom(np.asarray(im).astype('f'),.38)
    a+=tint(glow(.39,.591,.46,.13)*fog,63,97,117)
    save(a*.82,'shrine')

def foundry():
    seed(28)
    fog=cloud(6)
    a=mix(vec(20,24,31),vec(254,93,23),Y*1.42)+tint(fog-.38,72,31,11)
    a+=tint(glow(.49,.55,.38,.25)*fog,141,69,19)
    im=image(a)
    d=ImageDraw.Draw(im)
    for k in range(3):
        c=[(108,61,50),(60,39,44),(27,24,30)][k]
        for j in range(11-k*3):
            x=ri(0,W)
            if k>=1 and .365<x/W<.629:continue
            y=ri(210,770)
            w=ri(33,71)
            d.polygon([(x-1.5*w,1024),(x-w,y),(x+w,y),(x+1.6*w,1024)],c)
            for yy in range(y,1024,108):
                d.rectangle([x-w-16,yy,x+w+16,yy+15],c)
                d.line([x+w+6,yy,x+w+6,yy+15],(255,101,42),5)
                if r()<.34: d.line([x-w,yy+9,x+w,yy+9],(255,136,42),3)
        for y in range(922-k*97,1150,152):
            d.rectangle([0,y,W,y+27],c)
            for x in range(0,W,125):
                d.line([x,y+33,x+53,y+91,x+111,y+33],c,13)
                d.line([x,y-26,x,y],c,5)
                d.line([x,y+21,x+ri(9,66),y+21],(218,75,15),3)
            d.line([0,y-25,W,y-25],c,5)
    for x in [182,680,1891,2412]:
        for y in range(0,H,107):
            d.line([x-55,y,x+59,y+107,x+55,y,x-55,y+107],(23,23,27),15)
        for dx in [-62,62]:
            d.line([x+dx,0,x+dx,1090],(21,22,30),28)
            d.line([x+dx+13,0,x+dx+13,935],(121,48,27),3)
        d.line([x-33,466,x-33,586],(254,146,38),7)
    for x in [17,400,2463,2034]:
        d.arc([x-578,121,x+652,492],0,179,(24,26,33),width=10)
    a=np.asarray(im).astype('f')
    a+=tint(glow(.51,.52,.31,.25)*fog,150,72,15)
    a+=tint(glow(.5,.45,.41,.48)*np.maximum(0,cloud(5)-.51),231,89,13)
    save(bloom(a,.51)*.85,'foundry')

for scene in [lobby,district,shrine,foundry]:
    if len(sys.argv)==1 or scene.__name__ in sys.argv[1:]:scene()
