//! Khuôn bản ghi: mã nhóm và hằng số của từng loại bản ghi, js/dxf2018.js chỉ gửi giá trị (O_FORM + tên khuôn + các giá trị).
//!
//! Mỗi khuôn là dãy mục cách nhau bằng dấu ';':
//!   100:chữ   chữ cố định          70=1   số nguyên cố định      40~1   số thực cố định
//!   40v       một giá trị (số thực hoặc chữ, theo loại gửi sang)  70i    một số, ghi thành số nguyên    50g    góc rad → độ
//!   10p       điểm x y, z = 0      10q    điểm x y z             10d    điểm chỉ có x y
//!   O         {ACAD_REACTORS → chủ} rồi 330 chủ (một giá trị)
//!   *         danh sách cặp (mã, giá trị): số ở các mã số nguyên ghi thành số nguyên
//!   [ … ]     danh sách: số phần tử, rồi nội dung lặp cho từng phần tử (0 / 1 phần tử = phần có hoặc không)

pub enum T { Lit(i32, &'static str), Int(i32, f64), Real(i32, f64), V(i32), I(i32), Deg(i32), P2(i32), P3(i32), D(i32), Own, Pairs, Loop(Vec<T>) }

/// Mã nhóm mang số nguyên
pub fn is_int(c: i32) -> bool { matches!(c, 60..=79 | 90..=99 | 160..=179 | 270..=299 | 370..=389 | 400..=409 | 420..=429 | 440..=459 | 1060..=1071) }

pub fn parse(name: &str) -> Vec<T> {
    let f = FORMS.iter().find(|f| f.0 == name).unwrap_or_else(|| panic!("thiếu khuôn bản ghi {name}"));
    list(&mut f.1.split(';'))
}
fn list(it: &mut std::str::Split<'static, char>) -> Vec<T> {
    let mut o = Vec::new();
    while let Some(s) = it.next() {
        let t = match s { "]" => return o, "[" => T::Loop(list(it)), "O" => T::Own, "*" => T::Pairs, _ => {
            let n = s.find(|c: char| !c.is_ascii_digit()).unwrap(); let c: i32 = s[..n].parse().unwrap(); let r = &s[n + 1..];
            match s.as_bytes()[n] { b':' => T::Lit(c, r), b'=' => T::Int(c, r.parse().unwrap()), b'~' => T::Real(c, r.parse().unwrap()), b'v' => T::V(c), b'i' => T::I(c), b'g' => T::Deg(c), b'p' => T::P2(c), b'q' => T::P3(c), b'd' => T::D(c), _ => panic!("khuôn sai: {s}") }
        } };
        o.push(t);
    }
    o
}

const FORMS: &[(&str, &str)] = &[
    // từ điển, XRECORD
    ("DICT", "0:DICTIONARY;5v;O;100:AcDbDictionary;281=1;[;3v;350v;]"),
    ("DICT0", "0:DICTIONARY;5v;330v;100:AcDbDictionary;281=1;[;3v;350v;]"),
    ("XDICT", "0:DICTIONARY;5v;330v;100:AcDbDictionary;280=1;281=1;[;3v;360v;]"),
    ("XDICTR", "0:DICTIONARY;5v;O;100:AcDbDictionary;280=1;281=1;[;3v;360v;]"),
    ("ENTRY", "3v;360v"),
    ("XREC", "0:XRECORD;5v;O;100:AcDbXrecord;280=1"),
    ("XRECK", "0:XRECORD;5v;O;100:AcDbXrecord;280i"),
    ("UCS", "10v;20v;30v;11v;21v;31v;12v;22v;32v;79i;146v"),
    ("PAIRS", "*"),
    ("TAG", "1001v;1070=1"),
    // đối tượng
    ("LEADER", "100:AcDbLeader;3v;71i;72i;73i;74i;75=0;40v;41v;76i;[;10q;];[;340v;];210~0;220~0;230v;211p;212p;213p"),
    ("PLINE3D", "100:AcDb3dPolyline;66=1;10~0;20~0;30~0;70i"),
    ("VERT3D", "100:AcDbVertex;100:AcDb3dPolylineVertex;10q;70=32"),
    ("PLINE2D", "100:AcDb2dPolyline;66=1;10~0;20~0;30v;70i;[;40v;41v;];[;75i;]"),
    ("VERT2D", "100:AcDbVertex;100:AcDb2dVertex;10q;40v;41v;[;42v;];[;70i;];[;50g;]"),
    ("VERTIDS", "0:XRECORD;5v;O;100:AcDbXrecord;280=1;102:VERTEXIDENTIFIER;[;310v;]"),
    ("REGION", "100:AcDbModelerGeometry;290=0;2:{00000000-0000-0000-0000-000000000000}"),
    ("IMAGE", "100:AcDbRasterImage;90=0;10q;11q;12q;13d;340v;70i;280i;281i;282i;283i;290i;360v;71i;91i;[;14d;]"),
    ("PDFREF", "100:AcDbUnderlayReference;340v;10q;41v;42v;43v;50g;210~0;220~0;230v;280i;281i;282i;[;11d;]"),
    ("CIRCLE3", "100:AcDbCircle;10q;40v;210q;[;100:AcDbArc;50g;51g;]"),
    ("ELLIPSE3", "100:AcDbEllipse;10q;11q;210q;40v;41v;42v"),
    ("MTCOL", "101:Embedded Object;70i;10p;11p;40v;41v;42~0;43~0;71i;72i;44v;45v;73i;74i;[;46v;]"),
    ("MLINE", "100:AcDbMline;2v;340v;40v;70i;71i;72i;73i;10p;210~0;220~0;230~1;[;11p;12p;13p;[;74i;[;41v;];75=0;];]"),
    ("OLE", "100:AcDbOle2Frame;70i;3:OLE;10q;11q;71i;72i;73=0;90i;[;310v;];1:OLE"),
    ("WIPEOUT", "100:AcDbWipeout;90=0;10p;11v;21~0;31~0;12~0;22v;32~0;13~1;23~1;340:0;70=7;280=1;281=50;282=50;283=0;290=0;360:0;71=2;91i;[;14d;]"),
    ("HATCH", "100:AcDbHatch;10q;210~0;220~0;230~1;2v;70i;71i;91i"),
    ("HATCHEND", "[;47~1;];98i;[;10d;]"),
    ("GRAD", "450=1;451=0;460v;461v;452i;462v;453=2;463~0"),
    ("FCF", "100:AcDbFcf;3:Standard;10q;1v;[;210~0;220~0;230~-1;];11v;21v;31~0"),
    ("VPCLIP", "100:AcDbPolyline;90i;70=1;43~0;[;10d;]"),
    ("VIEWPORT", "100:AcDbViewport;10p;40v;41v;68i;69i;12d;13~0;23~0;14~10;24~10;15~10;25~10;16~0;26~0;36~1;17~0;27~0;37~0;42~50;43~0;44~0;45v;50~0;51g;72=1000;[;331v;];90i;[;340v;];1:;281=0;71i;74=0;110v;120v;130v;111v;121v;131v;112v;122v;132v;[;345v;];79i;146v;170=0;[;348v;]"),
    ("TBLOCK", "100:AcDbBlockReference;2v;10~0;20~0;30~0"),
    ("XLINE", "100:AcDbXline;10q;11p"),
    ("RAY", "100:AcDbRay;10q;11p"),
    ("HIDPT", "60=1;100:AcDbPoint;10p"),
    ("MLMAIN", "100:AcDbText;10p;40v;1:;[;50g;];7v;11p;[;210~0;220~0;230~-1;]"),
    ("MLDEF", "100:AcDbAttributeDefinition;280=0;3v;2v;70i;74=3;280=0"),
    ("MLATT", "100:AcDbAttribute;280=0;2v;70i;74=3;280=0"),
    ("MLEMB", "71i;72=0;11p;101:Embedded Object;10p;40v;41v;46~0;71i;72=5"),
    ("CDIMHEAD", "0:DIMENSION;5v;102:{ACAD_REACTORS;330v;102:};330v;100:AcDbEntity;[;67=1;];8v;100:AcDbDimension;280=0;10p;11p;70i;1v;71=5;42v;3v"),
    ("HIDHEAD", "0v;5v;[;102:{ACAD_REACTORS;[;330v;];102:};];330v;100:AcDbEntity;8v;[;6v;];[;62i;];60=1"),
    ("HIDLINE", "100:AcDbLine;10p;11p"),
    ("HIDDIM", "100:AcDbDimension;280=0;10p;11p;70i;1v;71=5;42v;3v"),
    ("DIMLIN", "100:AcDbAlignedDimension;13p;14p;[;50v;100:AcDbRotatedDimension;]"),
    ("DIMRAD", "100v;15p;40v"),
    ("DIMANG", "100v;13p;14p;15p;[;16p;]"),
    // khối động: đồ thị
    ("EVGRAPH", "0:ACAD_EVALUATION_GRAPH;5v;O;100:AcDbEvalGraph;96i;97i;[;91i;93=32;95i;360v;[;92i;];];[;92i;93i;94i;91i;91i;[;92i;];]"),
    ("EVNODE", "0v;5v;[;102:{ACAD_REACTORS;[;330v;];102:};];330v;100:AcDbEvalExpr;90i;98=33;99=427"),
    ("BELEM", "100:AcDbBlockElement;300v;98=33;99=427;1071=0"),
    ("BPARAM", "100:AcDbBlockParameter;280i;281=0"),
    ("BP1", "100:AcDbBlock1PtParameter;1010p;93i;170=0;171=0"),
    ("BP2", "100:AcDbBlock2PtParameter;1010p;1011p"),
    ("BP2GRIP", "170=4;91i;91i;91=0;91=0;171i;[;92i;301:DisplacementX;];172i;[;93i;302:DisplacementY;];173i;[;94i;303v;];174i;[;95i;304v;];177i"),
    ("BGRIPX", "100:AcDbBlockGripExpr;91i;300v"),
    ("BGRIP", "100:AcDbBlockGrip;91i;92i;1010p;280i;93=-1"),
    ("BVEC", "140v;141v;142~0"),
    ("BVIS", "100:AcDbBlockVisibilityParameter;281=1;301v;302:;91=0;93i;[;331v;];92i;[;303v;94i;[;332v;];95i;[;333v;];]"),
    ("BCON", "100:AcDbBlockConstraintParameter;330v;100v"),
    ("BCONV", "[;1011p;1012p;];305v;306:;140~0;[;280=0;];307:;96i;141v;142v;143v;175i;[;144v;]"),
    ("BTABLE", "100:AcDbBlockPropertiesTable;90=2;300v;301:;91i;[;340v;170i;171=-1;300:;301v;90i;170=-9999;*;290=0;291=1;292=1;293=0;294=0;302:;340:0;];92i;[;90i;*;];93i;290i;291=1;292=0"),
    ("BUSER", "100:AcDbBlockUserParameter;90=0;330v;301:;309:AcDbEvalVariant NULL = -9999;170i"),
    ("BLOOKP", "100:AcDbBlockLookUpParameter;303v;304:;94i"),
    ("BLOOKA", "100:AcDbBlockAction;70=0;71=0;1010p;100:AcDbBlockLookupAction;92i;93i;301:;[;302v;];[;303:;94i;95i;96i;282=0;305:Custom;281=0;304v;];303:;94i;95=1;96=0;282=1;305:Custom;281i;304:lookupString;280=1"),
    ("BPOINT", "100:AcDbBlock1PtParameter;1010p;93i;170=1;91i;301:UpdatedX;171=1;92i;302:UpdatedY;100:AcDbBlockPointParameter;303v;304:;1011p"),
    ("BBASE", "100:AcDbBlock1PtParameter;1010p;93=0;170=0;171=0;100:AcDbBlockBasepointParameter;1011~0;1021~0;1031~0;1012~0;1022~0;1032~0"),
    ("BALIGN", "170=4;91i;91=0;91=0;91=0;171=0;172=0;173=0;174=0;177=0;100:AcDbBlockAlignmentParameter;280i"),
    ("BLIN", "100:AcDbBlockLinearParameter;305v;306:;140~0;307:;96=0;141~0;142~0;143~0;175=0"),
    ("BROT", "100:AcDbBlockRotationParameter;305v;306:;1011p;140~0;307:;96=0;141~0;142~0;143~0;175=0"),
    ("BXY", "100:AcDbBlockXYParameter;305v;306v;307:;308:;141~0;140~0;309:;97=0;146~0;147~0;148~0;176=0;410:;96=0;142~0;143~0;144~0;175=0"),
    ("BPOLAR", "100:AcDbBlockPolarParameter;305v;306:;307:Angle;308:;140~0;309:;96=0;141~0;142~0;143~0;175=0;410:;97=0;145~0;146~0;147~0;176=0"),
    ("BFLIP", "100:AcDbBlockFlipParameter;305v;306:;307:Not flipped;308:Flipped;1012p;309:UpdatedFlip;96i"),
    ("BACT", "100:AcDbBlockAction;70i;[;91i;];71i;[;330v;];1010p"),
    ("BABASE", "100:AcDbBlockActionWithBasePt;92i;93i;301:UpdatedBaseX;302:UpdatedBaseY;1011p;280i;1012~0;1022~0;1032~0"),
    ("BMOVE", "100:AcDbBlockMoveAction;92i;301v;93i;302v;140v;141v;280=0"),
    ("BSTRETCH", "100:AcDbBlockStretchAction;92i;301v;93i;302v;72=2;1011d;1011d;73i;[;331v;74i;[;94i;];];75i;[;95i;76i;[;94i;];];140v;141v;280=0"),
    ("BPSTRETCH", "100:AcDbBlockPolarStretchAction;92i;301:EndXDelta;93i;302:EndYDelta;94i;303:Base;95i;304:End;96i;305:UpdatedBase;97i;306:UpdatedEnd;73=2;1011d;1011d;72i;[;331v;];74i;[;332v;75i;[;76i;];];78=0;141~1;140~0;77=0"),
    ("BSCALE", "100:AcDbBlockScaleAction;94i;95i;96i;303:Scale;304:XScale;305:YScale"),
    ("BROTA", "100:AcDbBlockRotationAction;94i;303:AngleDelta"),
    ("BFLIPA", "100:AcDbBlockFlipAction;92i;93i;94i;95i;301:Flip;302:UpdatedFlip;303:UpdatedBase;304:UpdatedEnd"),
    ("BARRAY", "100:AcDbBlockArrayAction;92i;93i;94i;95i;301:Base;302:End;303:UpdatedBase;304:UpdatedEnd;140v;141v"),
    ("BREPDATA", "0:ACDB_BLOCKREPRESENTATION_DATA;5v;O;100:AcDbBlockRepresentationData;70=1;340v"),
    ("BREPVAL", "1071i;1071i;70=25;70=104;*"),
    ("SPFILTER", "0:SPATIAL_FILTER;5v;[;102:{ACAD_XDICTIONARY;360v;102:};];O;100:AcDbFilter;100:AcDbSpatialFilter;70i;[;10d;];210~0;220~0;230~1;11~0;21~0;31~0;71i;72i;[;40v;];73i;[;41v;];40~1;40~0;40~0;40~0;40~0;40~1;40~0;40~0;40~0;40~0;40~1;40~0;40~1;40~0;40~0;40~0;40~0;40~1;40~0;40~0;40~0;40~0;40~1;40~0"),
    ("CLIPPTS", "102v;[;10p;]"),
    ("BREAKDATA", "0:BREAKDATA;5v;O;100:AcDbBreakData;70=0;330v;90i;[;100:AcDbBreakPointRef;71=0;72=0;91=-1;10~0;20~0;30~0;11~0;21~0;31~0;331v;73=2;92=0;];[;100:AcDbBreakPointRef;71=2;72=0;91i;10p;11p;]"),
    // mạng ràng buộc
    ("ASNET", "0:ACDBASSOCNETWORK;5v;102:{ACAD_REACTORS;330v;102:}"),
    ("ASVAR", "0:ACDBASSOCVARIABLE;5v;[;102:{ACAD_REACTORS;[;330v;];102:};]"),
    ("ASACT", "330v;100:AcDbAssocAction;90=2;90=0;330v;360:0;90i;90i;90=0;90=0;90=0;90=0;90=0"),
    ("ASROOT", "100:AcDbAssocNetwork;90=0;90=100000;90i;[;330v;];90=0"),
    ("ASLIST", "100:AcDbAssocNetwork;90=0;90i;90i;[;360v;];90=0"),
    ("ASVARV", "100:AcDbAssocVariable;90=2;1v;1v;1:AcDbCalc:1.0;1:;[;1v;];[;40v;];290=0;290=0;90i;[;360v;90i;]"),
    ("ASVDEP", "0:ACDBASSOCVALUEDEPENDENCY;5v;330v;100:AcDbAssocDependency;90=2;90=0;290=1;290=0;290=1;290=1;90=0;330v;290=0;330v;330v;360:0;90i;100:AcDbAssocValueDependency;90=0;1:;40v"),
    ("ASDEP", "0:ACDBASSOCDEPENDENCY;5v;330v;100:AcDbAssocDependency;90=2;90=0;[;290i;];90=0;330v;290=0;330v;330v;360v;90i"),
    ("ASBODY", "0v;5v;330v;100:AcDbAssocDependencyBody;90=1;100:AcDbImpAssocDimDependencyBodyBase;90=1;1v;100v;90i"),
    ("ASGROUP", "0:ACDBASSOC2DCONSTRAINTGROUP;5v"),
    ("ASGROUPH", "90=2;70=0;10~0;20~0;30~0;10~1;20~0;30~0;10~0;20~1;30~0;360:0;90i;[;360v;];90i;90=0;90=0;290=0;90i;[;1v;90i;]"),
    ("ASGNODE", "90i;90i;[;90i;];70i;[;330v;]"),
    ("ASGDEP", "0:ACDBASSOCGEOMDEPENDENCY;5v;330v;100:AcDbAssocDependency;90=2;90=0;290=1;290=1;290=1;290=1;90=-10000;330v;290i;[;1:AcDbImpBlockRefPathObjectId;90=0;91i;[;281=0;280=1;332v;];];330v;330v;360:0;90i;100:AcDbAssocGeomDependency;90=0;290=1;1v;[;90=1;90i;90i;290=0;];[;90=0;90i;90i;];290=0"),
    // bảng
    ("BLOCK", "0:BLOCK;5v;330v;100:AcDbEntity;[;67=1;];8:0;100:AcDbBlockBegin;2v;70i;[;71=1;];10p;3v;1v"),
    ("ENDBLK", "0:ENDBLK;5v;330v;100:AcDbEntity;[;67=1;];8:0;100:AcDbBlockEnd"),
    ("TABLE", "0:TABLE;2v;5v;330~0;100:AcDbSymbolTable;70i"),
    ("ENDTAB", "0:ENDTAB"),
    ("REC", "0v;5v;[;102:{ACAD_XDICTIONARY;360v;102:};];330v;100:AcDbSymbolTableRecord;100v;2v;[;70i;]"),
    ("RECDIM", "0:DIMSTYLE;105v;330v;100:AcDbSymbolTableRecord;100:AcDbDimStyleTableRecord;2v;70i"),
    ("VPORT", "10~0;20~0;11~1;21~1;12d;13~0;23~0;14~10;24~10;15~10;25~10;16~0;26~0;36~1;17~0;27~0;37~0;40v;41~1.6;42~50;43~0;44~0;50~0;51v;71=0;72=1000;73=1;74=3;75=0;76=0;77=0;78=0;281=0;65=1;110v;120v;130v;111v;121v;131v;112v;122v;132v;[;345v;];79i;146v"),
    ("LTYPE", "3v;72=65;73i;40v;[;49v;74=0;]"),
    ("STYLE", "40v;41v;50v;71i;42v;3v;4v"),
    ("DIMTAB", "100:AcDbDimStyleTable;71i;[;340v;]"),
    ("DIMBRK", "1001:ACAD_DSTYLE_DIMBREAK;1070=391;1040v"),
    ("DIMTFX", "1001:ACAD_DSTYLE_DIMTEXT_FILL;1070=376;1070i;1070=377;1004v"), // nền chữ của kiểu, DWG 2000 / 2004
    ("BLKREC", "340v;70i;280=1;281=0;[;1001:AcDbBlockRepETag;1070=1;1071i;1001:AcDbDynamicBlockGUID;1000v;];[;1001:AcDbBlockRepBTag;1070=1;1005v;]"),
    // OBJECTS
    ("GROUP", "0:GROUP;5v;O;100:AcDbGroup;300v;70i;71i;[;340v;]"),
    ("PLOTSET", "0:PLOTSETTINGS;5v;O"),
    ("PLOTTR", "1001:PLOTTRANSPARENCY;1071i"),
    ("PSNAME", "0:ACDBDICTIONARYWDFLT;5v;O;100:AcDbDictionary;281=1;[;3v;350v;];100:AcDbDictionaryWithDefault;340v;[;0:ACDBPLACEHOLDER;5v;O;]"),
    ("MATREC", "0:MATERIAL;5v;O;100:AcDbMaterial;*"),
    ("VSTREC", "0:VISUALSTYLE;5v;O;100:AcDbVisualStyle;*"),
    ("MLSTYLE", "0:MLINESTYLE;5v;O;100:AcDbMlineStyle;2v;70i;3v"),
    ("MLEADST", "0:MLEADERSTYLE;5v;O;100:AcDbMLeaderStyle;*"),
    ("IMAGEDEF", "0:IMAGEDEF;5v;102:{ACAD_REACTORS;330v;[;330v;];102:};330v;100:AcDbRasterImageDef;90=0;1v;10d;11d;280i;281i;[;0:IMAGEDEF_REACTOR;5v;330v;100:AcDbRasterImageDefReactor;90=2;330v;]"),
    ("PDFDEF", "0:PDFDEFINITION;5v;102:{ACAD_REACTORS;330v;[;330v;];102:};330v;100:AcDbUnderlayDefinition;1v;2v;[;1001:ACAD;1000v;]"),
    ("RASTVAR", "0:RASTERVARIABLES;5v;O;100:AcDbRasterVariables;90=0;70i;71=1;72=5"),
    ("DICTVAR", "0:DICTIONARYVAR;5v;O;100:DictionaryVariables;280=0;1v"),
    ("WIPEVAR", "0:WIPEOUTVARIABLES;5v;O;100:AcDbWipeoutVariables;70i"),
    ("LAYOUT", "0:LAYOUT;5v;O"),
    ("PLOTDEF", "100:AcDbPlotSettings;1:;2:none_device;4v;6:;40~0;41~0;42~0;43~0;44v;45v;46~0;47~0;48~0;49~0;140~0;141~0;142~1;143~1;70i;72=1;73=0;74i;7v;75=16;76=0;77=2;78=300;147~1;148~0;149~0"),
    ("LAYOUTV", "100:AcDbLayout;1v;70=1;71i;10d;11d;12~0;22~0;32~0;14p;15p;146~0;13~0;23~0;33~0;16~1;26~0;36~0;17~0;27~1;37~0;76=0;330v"),
    ("ACDSREC", "0:ACDSRECORD;90=1;2:AcDbDs::ID;280=10;320v;2:ASM_Data;280=15;94i"),
    ("CLASS", "0:CLASS;1v;2v;3v;90i;91i;280=0;281i"),
    // đầu tệp
    ("HEADER", "0:SECTION;2:HEADER;9:$ACADVER;1:AC1032;9:$ACADMAINTVER;90=105;9:$DWGCODEPAGE;3:ANSI_1252;*;9:$INSBASE;10~0;20~0;30~0;9:$EXTMIN;10p;9:$EXTMAX;10p;*;9:$PLIMMIN;10~0;20~0;9:$PLIMMAX;10d;9:$LTSCALE;40v;*;9:$ATTMODE;70i;9:$FILLMODE;70i;9:$SPLFRAME;70i;9:$MIRRTEXT;70i;9:$XCLIPFRAME;280i;9:$TEXTSIZE;40v;9:$TEXTSTYLE;7v;9:$CLAYER;8v;9:$CELTYPE;6v;9:$CECOLOR;62i;[;420i;];*;9:$DIMSTYLE;2v;9:$DIMSCALE;40v;9:$DIMASZ;40v;9:$DIMTXT;40v;9:$DIMEXO;40v;9:$DIMEXE;40v;9:$DIMGAP;40v;9:$DIMTSZ;40v;9:$DIMBLK;1v;9:$DIMSAH;70i;9:$DIMBLK1;1v;9:$DIMBLK2;1v;[;9v;70i;];9:$DIMLFAC;40v;9:$DIMRND;40v;9:$DIMDEC;70i;9:$DIMZIN;70i;*;9:$INSUNITS;70i;*;9:$TILEMODE;70i;[;9:$CEPSNTYPE;380i;];[;9:$CEPSNID;390v;];[;9:$PSTYLEMODE;290i;];*;9:$HANDSEED;5v;0:ENDSEC"),
];
